from __future__ import annotations

import argparse
import json
from collections import deque
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterable

import numpy as np
from PIL import Image

CELL_WIDTH = 480
CELL_HEIGHT = 520
FOOTLINE_Y = 500
SHEET_COLUMNS = 3
SHEET_ROWS = 2

POSES = [
    {"name": "neutral", "description": "Neutral upright full-body stance."},
    {"name": "left-step", "description": "Controlled step toward the left with a leading gesture."},
    {"name": "extended-gesture", "description": "Extended arm and prop or sleeve gesture."},
    {"name": "finale-flourish", "description": "Theatrical flourish with the signature prop and flowing costume."},
    {"name": "ready-rise", "description": "Raised or ready stance with a slight athletic lift."},
    {"name": "bowed-close", "description": "Respectful bowed closing gesture."},
]


@dataclass(frozen=True)
class PoseSource:
    label: str
    path: Path
    cell: tuple[int, int] | None = None


@dataclass
class ExtractedPose:
    label: str
    rgba: Image.Image
    bbox: tuple[int, int, int, int]
    source_size: tuple[int, int]
    foreground_pixels: int


def load_rgb(path: Path) -> np.ndarray:
    with Image.open(path) as image:
        return np.asarray(image.convert("RGB"), dtype=np.uint8)


def magenta_like(rgb: np.ndarray) -> np.ndarray:
    r = rgb[..., 0].astype(np.int16)
    g = rgb[..., 1].astype(np.int16)
    b = rgb[..., 2].astype(np.int16)
    return (
        (r >= 125)
        & (b >= 115)
        & (g <= 145)
        & (r >= g + 35)
        & (b >= g + 35)
        & (np.abs(r - b) <= 125)
    )


def border_mask(height: int, width: int) -> np.ndarray:
    mask = np.zeros((height, width), dtype=bool)
    mask[0, :] = True
    mask[-1, :] = True
    mask[:, 0] = True
    mask[:, -1] = True
    return mask


def connected_from_border(candidate: np.ndarray) -> np.ndarray:
    height, width = candidate.shape
    visited = np.zeros_like(candidate, dtype=bool)
    queue: deque[tuple[int, int]] = deque()
    for x in range(width):
        if candidate[0, x]:
            visited[0, x] = True
            queue.append((0, x))
        if candidate[height - 1, x] and not visited[height - 1, x]:
            visited[height - 1, x] = True
            queue.append((height - 1, x))
    for y in range(1, height - 1):
        if candidate[y, 0] and not visited[y, 0]:
            visited[y, 0] = True
            queue.append((y, 0))
        if candidate[y, width - 1] and not visited[y, width - 1]:
            visited[y, width - 1] = True
            queue.append((y, width - 1))
    while queue:
        y, x = queue.popleft()
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if not dx and not dy:
                    continue
                ny, nx = y + dy, x + dx
                if 0 <= ny < height and 0 <= nx < width and candidate[ny, nx] and not visited[ny, nx]:
                    visited[ny, nx] = True
                    queue.append((ny, nx))
    return visited


def connected_components(mask: np.ndarray) -> Iterable[tuple[int, tuple[int, int, int, int]]]:
    height, width = mask.shape
    visited = np.zeros_like(mask, dtype=bool)
    for y in range(height):
        for x in range(width):
            if not mask[y, x] or visited[y, x]:
                continue
            queue: deque[tuple[int, int]] = deque([(y, x)])
            visited[y, x] = True
            count = 0
            min_x = max_x = x
            min_y = max_y = y
            while queue:
                cy, cx = queue.popleft()
                count += 1
                min_x = min(min_x, cx)
                max_x = max(max_x, cx)
                min_y = min(min_y, cy)
                max_y = max(max_y, cy)
                for dy in (-1, 0, 1):
                    for dx in (-1, 0, 1):
                        if not dx and not dy:
                            continue
                        ny, nx = cy + dy, cx + dx
                        if 0 <= ny < height and 0 <= nx < width and mask[ny, nx] and not visited[ny, nx]:
                            visited[ny, nx] = True
                            queue.append((ny, nx))
            yield count, (min_x, min_y, max_x + 1, max_y + 1)


def extract_rgba(rgb: np.ndarray, label: str) -> ExtractedPose:
    height, width = rgb.shape[:2]
    key_pixels = magenta_like(rgb)
    border = border_mask(height, width)
    border_key = key_pixels & border
    sample = rgb[border_key]
    if sample.size == 0:
        sample = rgb[key_pixels]
    if sample.size == 0:
        raise ValueError(f"{label}: no magenta-like border pixels found for chroma key")
    background = np.median(sample.reshape(-1, 3), axis=0).astype(np.float32)

    background_mask = connected_from_border(key_pixels)
    distance = np.linalg.norm(rgb.astype(np.float32) - background, axis=2)

    # Remove anti-aliased magenta fringes next to the border-connected key.
    soft_key = (
        (distance <= 112.0)
        & (rgb[..., 0].astype(np.int16) >= rgb[..., 1].astype(np.int16) + 18)
        & (rgb[..., 2].astype(np.int16) >= rgb[..., 1].astype(np.int16) + 18)
    )
    ring = background_mask.copy()
    for _ in range(2):
        expanded = ring.copy()
        expanded[1:, :] |= ring[:-1, :]
        expanded[:-1, :] |= ring[1:, :]
        expanded[:, 1:] |= ring[:, :-1]
        expanded[:, :-1] |= ring[:, 1:]
        ring = expanded
    fringe = ring & ~background_mask & soft_key

    alpha = np.full((height, width), 255, dtype=np.uint8)
    alpha[background_mask] = 0
    fringe_alpha = np.clip((distance[fringe] - 28.0) / 84.0 * 255.0, 0.0, 255.0).astype(np.uint8)
    alpha[fringe] = np.minimum(alpha[fringe], fringe_alpha)

    # Discard tiny isolated speckles left by the generated raster.
    solid = alpha >= 16
    keep = np.zeros_like(solid)
    minimum_component = max(12, int(height * width * 0.000025))
    for count, bbox in connected_components(solid):
        if count >= minimum_component:
            min_x, min_y, max_x, max_y = bbox
            keep[min_y:max_y, min_x:max_x] |= solid[min_y:max_y, min_x:max_x]
    alpha[~keep] = 0

    visible = alpha >= 16
    ys, xs = np.where(visible)
    if xs.size == 0:
        raise ValueError(f"{label}: chroma key removed the entire pose")
    bbox = (int(xs.min()), int(ys.min()), int(xs.max() + 1), int(ys.max() + 1))
    rgba = np.dstack([rgb, alpha]).astype(np.uint8)
    rgba[alpha == 0, :3] = 0
    return ExtractedPose(label, Image.fromarray(rgba, "RGBA"), bbox, (width, height), int(visible.sum()))


def crop_cell(path: Path, row: int, col: int) -> np.ndarray:
    rgb = load_rgb(path)
    if rgb.shape[0] % SHEET_ROWS or rgb.shape[1] % SHEET_COLUMNS:
        raise ValueError(f"{path}: source size {rgb.shape[1]}x{rgb.shape[0]} is not divisible into 3x2 cells")
    cell_height = rgb.shape[0] // SHEET_ROWS
    cell_width = rgb.shape[1] // SHEET_COLUMNS
    return rgb[row * cell_height : (row + 1) * cell_height, col * cell_width : (col + 1) * cell_width]


def load_pose(source: PoseSource) -> ExtractedPose:
    if source.cell is None:
        rgb = load_rgb(source.path)
    else:
        row, col = source.cell
        rgb = crop_cell(source.path, row, col)
    return extract_rgba(rgb, source.label)


def compose_actor(poses: list[ExtractedPose], output: Path) -> dict:
    max_width = max(p.bbox[2] - p.bbox[0] for p in poses)
    max_height = max(p.bbox[3] - p.bbox[1] for p in poses)
    scale = min((CELL_WIDTH - 20) / max_width, (FOOTLINE_Y - 30) / max_height)
    if scale <= 0:
        raise ValueError("invalid normalization scale")

    sheet = Image.new("RGBA", (CELL_WIDTH * SHEET_COLUMNS, CELL_HEIGHT * SHEET_ROWS), (0, 0, 0, 0))
    pose_records = []
    for index, pose in enumerate(poses):
        min_x, min_y, max_x, max_y = pose.bbox
        crop = pose.rgba.crop((min_x, min_y, max_x, max_y))
        resized = crop.resize(
            (max(1, round(crop.width * scale)), max(1, round(crop.height * scale))),
            Image.Resampling.LANCZOS,
        )
        col = index % SHEET_COLUMNS
        row = index // SHEET_COLUMNS
        cell_x = col * CELL_WIDTH
        cell_y = row * CELL_HEIGHT
        x = cell_x + (CELL_WIDTH - resized.width) // 2
        y = cell_y + FOOTLINE_Y - resized.height
        if x < cell_x + 8 or x + resized.width > cell_x + CELL_WIDTH - 8:
            raise ValueError(f"{pose.label}: normalized width does not leave cell padding")
        if y < cell_y + 20 or y + resized.height > cell_y + FOOTLINE_Y:
            raise ValueError(f"{pose.label}: normalized height does not leave cell padding")
        sheet.alpha_composite(resized, (x, y))
        pose_records.append(
            {
                "index": index,
                "name": POSES[index]["name"],
                "crop": [cell_x, cell_y, CELL_WIDTH, CELL_HEIGHT],
                "source_label": pose.label,
                "source_size": list(pose.source_size),
                "source_bbox": list(pose.bbox),
                "foreground_pixels": pose.foreground_pixels,
                "normalization_scale": round(scale, 5),
                "normalized_bbox": [x, y, x + resized.width, y + resized.height],
            }
        )
    output.parent.mkdir(parents=True, exist_ok=True)
    sheet_array = np.array(sheet, dtype=np.uint8, copy=True)
    sheet_array[sheet_array[..., 3] == 0, :3] = 0
    sheet = Image.fromarray(sheet_array, "RGBA")
    sheet.save(output, format="WEBP", lossless=True, method=6, exact=True)
    return {
        "asset": output.name.removesuffix(".webp"),
        "dimensions": [sheet.width, sheet.height],
        "cell_dimensions": [CELL_WIDTH, CELL_HEIGHT],
        "footline_y_in_cell": FOOTLINE_Y,
        "normalization_scale": round(scale, 5),
        "poses": pose_records,
    }


def build_sources(wusheng: Path, huadan: Path, replacements: Path) -> tuple[list[PoseSource], list[PoseSource]]:
    return (
        [
            PoseSource("wusheng-neutral", wusheng, (0, 0)),
            PoseSource("wusheng-left-step", wusheng, (0, 1)),
            PoseSource("wusheng-extended-replacement", replacements / "wusheng-top-right.png"),
            PoseSource("wusheng-flourish-replacement", replacements / "wusheng-bottom-left.png"),
            PoseSource("wusheng-ready-rise", wusheng, (1, 1)),
            PoseSource("wusheng-bowed-close", wusheng, (1, 2)),
        ],
        [
            PoseSource("huadan-neutral", huadan, (0, 0)),
            PoseSource("huadan-left-step-replacement", replacements / "huadan-top-middle.png"),
            PoseSource("huadan-extended-fan", huadan, (0, 2)),
            PoseSource("huadan-flourish", huadan, (1, 0)),
            PoseSource("huadan-ready-rise", huadan, (1, 1)),
            PoseSource("huadan-bowed-close", huadan, (1, 2)),
        ],
    )


def write_characters(path: Path) -> None:
    characters = [
        {
            "id": "yunsheng",
            "name": "柳云笙",
            "subtitle": "青衣 / 水袖",
            "accent": "#6fd9c5",
            "style": "sleeve",
            "poses": [{"asset": f"pose{index}"} for index in range(8)],
        },
        {
            "id": "chiyan",
            "name": "陆照川",
            "subtitle": "武生 / 行剑",
            "accent": "#ef9a65",
            "style": "blade",
            "poses": [{"asset": "actor-wusheng", "crop": [index % 3 * CELL_WIDTH, index // 3 * CELL_HEIGHT, CELL_WIDTH, CELL_HEIGHT]} for index in range(6)],
        },
        {
            "id": "jinyao",
            "name": "苏锦瑶",
            "subtitle": "花旦 / 扇舞",
            "accent": "#e9a7bc",
            "style": "fan",
            "poses": [{"asset": "actor-huadan", "crop": [index % 3 * CELL_WIDTH, index // 3 * CELL_HEIGHT, CELL_WIDTH, CELL_HEIGHT]} for index in range(6)],
        },
    ]
    path.write_text(json.dumps(characters, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def write_provenance(path: Path, wusheng_meta: dict, huadan_meta: dict) -> None:
    generated_at = datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")
    document = {
        "generated_at": generated_at,
        "style_reference": "assets/pose0.webp",
        "source": {
            "type": "API AI generation",
            "provider": "Agnes AI",
            "model": "agnes-image-2.1-flash",
            "endpoint": "https://apihub.agnes-ai.com/v1/images/generations",
            "requested_sizes": ["1536x1024", "1024x1024"],
            "background": "Generated magenta chroma-key field, removed by border-connected color masking with a soft anti-aliased fringe pass.",
        },
        "processing": {
            "output_cell": [CELL_WIDTH, CELL_HEIGHT],
            "output_sheet": [CELL_WIDTH * SHEET_COLUMNS, CELL_HEIGHT * SHEET_ROWS],
            "footline_y_in_cell": FOOTLINE_Y,
            "alpha": "RGBA source extraction, transparent output WebP, per-actor uniform scale, common bottom footline.",
            "script": "scripts/prepare_actors.py",
        },
        "characters": [
            {
                "id": "chiyan",
                "name": "陆照川",
                "role": "武生 / 行剑",
                "asset": "assets/actor-wusheng.webp",
                "sheet": wusheng_meta,
                "pose_descriptions": [
                    "Neutral upright stance with the sheathed ceremonial sword at the side.",
                    "Controlled left step with a leading open-hand gesture.",
                    "Extended arm gesture with a short ceremonial sword angled outward.",
                    "Finale flourish with raised arm, feather plume, and flowing ribbons.",
                    "Ready/rise athletic stance with the sword hand prepared.",
                    "Respectful bowed close with the sword lowered near the body.",
                ],
                "limitations": [
                    "The actor and poses are AI-generated raster illustrations, so fine facial and hand details can vary between cells.",
                    "The short ceremonial sword and feather plume are stylized props and should be treated as painted sprite details.",
                    "Magenta chroma removal can slightly soften anti-aliased costume edges, especially near pale sleeves or feathers.",
                ],
            },
            {
                "id": "jinyao",
                "name": "苏锦瑶",
                "role": "花旦 / 扇舞",
                "asset": "assets/actor-huadan.webp",
                "sheet": huadan_meta,
                "pose_descriptions": [
                    "Neutral upright stance with the closed round fan at the side.",
                    "Graceful left step with the closed round fan leading forward.",
                    "Extended sleeve gesture with the round fan opened at shoulder height.",
                    "Finale flourish with raised open fan and flowing sleeves.",
                    "Ready/rise lifted step with the fan held forward.",
                    "Gentle bowed close with the round fan held near the chest.",
                ],
                "limitations": [
                    "The actor and poses are AI-generated raster illustrations, so fine facial and hand details can vary between cells.",
                    "The round folding fan is a painted prop and may not preserve identical rib detail at sprite scale.",
                    "Magenta chroma removal can slightly soften anti-aliased costume edges, especially near pale sleeves or fan edges.",
                ],
            },
        ],
    }
    path.write_text(json.dumps(document, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description="Prepare aligned transparent actor sprite sheets from Agnes source sheets.")
    parser.add_argument("--wusheng-source", type=Path, required=True)
    parser.add_argument("--huadan-source", type=Path, required=True)
    parser.add_argument("--replacements", type=Path, required=True)
    parser.add_argument("--project-root", type=Path, required=True)
    args = parser.parse_args()

    wusheng_sources, huadan_sources = build_sources(args.wusheng_source, args.huadan_source, args.replacements)
    wusheng_poses = [load_pose(source) for source in wusheng_sources]
    huadan_poses = [load_pose(source) for source in huadan_sources]
    assets_dir = args.project_root / "assets"
    docs_dir = args.project_root / "docs"
    wusheng_meta = compose_actor(wusheng_poses, assets_dir / "actor-wusheng.webp")
    huadan_meta = compose_actor(huadan_poses, assets_dir / "actor-huadan.webp")
    write_characters(assets_dir / "characters.json")
    write_provenance(docs_dir / "character-assets.json", wusheng_meta, huadan_meta)

    print(json.dumps({"wusheng": wusheng_meta, "huadan": huadan_meta}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
