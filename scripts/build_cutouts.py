"""Build clean original paintings and paper-cutout sprites from ttn.brk artworks.

Reads raw Instagram images from ``assets/art/raw/``, writes clean border-free
originals (max 800px) into ``assets/art/originals/``, extracts silhouette
paper-cutout sprites with a 5px ``#faf4e8`` paper rim and soft drop shadow into
``assets/art/cutouts/``, and renders ``assets/art/_contact_sheet.png`` for
visual inspection.
"""

from __future__ import annotations

import os
from collections import deque
from pathlib import Path
from typing import Iterable, Sequence, Tuple

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[1]
RAW_DIR = ROOT / "assets" / "art" / "raw"
ORIG_DIR = ROOT / "assets" / "art" / "originals"
CUT_DIR = ROOT / "assets" / "art" / "cutouts"
CONTACT_SHEET = ROOT / "assets" / "art" / "_contact_sheet.png"

PAPER_RIM_HEX = (250, 244, 232)  # #faf4e8 warm paper rim
RIM_WIDTH_PX = 5
MAX_ORIGINAL_DIM = 800
MAX_CUTOUT_DIM = 680


def resize_max(im: Image.Image, max_dim: int) -> Image.Image:
    """Resize ``im`` preserving aspect ratio so ``max(w, h) <= max_dim``."""
    w, h = im.size
    if max(w, h) <= max_dim:
        return im
    scale = max_dim / float(max(w, h))
    nw = max(1, int(round(w * scale)))
    nh = max(1, int(round(h * scale)))
    return im.resize((nw, nh), Image.Resampling.LANCZOS)


def crop_pct(im: Image.Image, x0: float, y0: float, x1: float, y1: float) -> Image.Image:
    """Crop ``im`` using normalized [0..1] coordinates."""
    w, h = im.size
    return im.crop((
        int(round(w * x0)),
        int(round(h * y0)),
        int(round(w * x1)),
        int(round(h * y1)),
    ))


def poly_mask(shape: Tuple[int, int], points_pct: Sequence[Tuple[float, float]]) -> np.ndarray:
    """Rasterize a polygon specified in normalized [0..1] coordinates."""
    h, w = shape
    pts = [(p[0] * w, p[1] * h) for p in points_pct]
    canvas = Image.new("L", (w, h), 0)
    ImageDraw.Draw(canvas).polygon(pts, fill=255)
    return np.asarray(canvas, dtype=np.uint8) > 127


def flood_fill_edges(bg_candidate: np.ndarray) -> np.ndarray:
    """Return True for ``bg_candidate`` pixels connected to the image border."""
    h, w = bg_candidate.shape
    seed = np.zeros((h, w), dtype=bool)
    seed[0, :] = bg_candidate[0, :]
    seed[-1, :] = bg_candidate[-1, :]
    seed[:, 0] = bg_candidate[:, 0]
    seed[:, -1] = bg_candidate[:, -1]
    if not seed.any():
        return seed
    labeled, _ = ndimage.label(bg_candidate, structure=np.ones((3, 3), dtype=int))
    border_labels = np.unique(labeled[seed])
    border_labels = border_labels[border_labels > 0]
    return np.isin(labeled, border_labels)


def keep_largest_components(mask: np.ndarray, min_area_ratio: float = 0.02) -> np.ndarray:
    """Keep foreground components whose area is at least ``min_area_ratio`` of the largest."""
    labeled, num = ndimage.label(mask, structure=np.ones((3, 3), dtype=int))
    if num == 0:
        return mask
    sizes = ndimage.sum(mask, labeled, range(1, num + 1))
    max_sz = float(np.max(sizes))
    keep_ids = [i + 1 for i, sz in enumerate(sizes) if sz >= max_sz * min_area_ratio]
    return np.isin(labeled, keep_ids)


def smooth_mask(mask: np.ndarray, close_r: int = 2, open_r: int = 2, blur_sigma: float = 0.9) -> np.ndarray:
    """Morphologically clean and anti-alias a binary foreground mask into [0..1] alpha."""
    m = mask.copy()
    if close_r > 0:
        yy, xx = np.ogrid[-close_r:close_r + 1, -close_r:close_r + 1]
        st = (xx * xx + yy * yy) <= close_r * close_r
        m = ndimage.binary_closing(m, structure=st)
    if open_r > 0:
        yy, xx = np.ogrid[-open_r:open_r + 1, -open_r:open_r + 1]
        st = (xx * xx + yy * yy) <= open_r * open_r
        m = ndimage.binary_opening(m, structure=st)
    m = ndimage.binary_fill_holes(m)
    m = keep_largest_components(m, min_area_ratio=0.03)
    if blur_sigma > 0:
        alpha = ndimage.gaussian_filter(m.astype(np.float32), sigma=blur_sigma)
        alpha = np.clip((alpha - 0.18) / 0.64, 0.0, 1.0)
    else:
        alpha = m.astype(np.float32)
    return alpha


def apply_paper_cutout(
    rgb_img: Image.Image,
    fg_alpha: np.ndarray,
    rim_px: int = RIM_WIDTH_PX,
    max_dim: int = MAX_CUTOUT_DIM,
) -> Image.Image:
    """Composite a 5px warm-white paper rim and soft drop shadow around ``fg_alpha``."""
    # Crop tightly around foreground first so rim_px is in output-space pixels.
    ys, xs = np.where(fg_alpha > 0.08)
    if len(xs) == 0:
        raise ValueError("Empty foreground mask")
    x0, x1 = int(xs.min()), int(xs.max()) + 1
    y0, y1 = int(ys.min()), int(ys.max()) + 1

    rgb_crop = rgb_img.crop((x0, y0, x1, y1)).convert("RGB")
    alpha_crop = fg_alpha[y0:y1, x0:x1]

    # Scale subject so final sticker fits cleanly inside max_dim.
    cw, ch = rgb_crop.size
    inner_max = max(120, max_dim - 40)
    if max(cw, ch) > inner_max:
        sc = inner_max / float(max(cw, ch))
        nw, nh = max(1, int(round(cw * sc))), max(1, int(round(ch * sc)))
        rgb_crop = rgb_crop.resize((nw, nh), Image.Resampling.LANCZOS)
        a_im = Image.fromarray(np.clip(alpha_crop * 255.0, 0, 255).astype(np.uint8))
        a_im = a_im.resize((nw, nh), Image.Resampling.LANCZOS)
        alpha_crop = np.asarray(a_im, dtype=np.float32) / 255.0

    # Pad canvas for paper rim + drop shadow.
    pad = rim_px + 18
    h, w = alpha_crop.shape
    H, W = h + 2 * pad, w + 2 * pad

    padded_alpha = np.zeros((H, W), dtype=np.float32)
    padded_alpha[pad:pad + h, pad:pad + w] = alpha_crop

    padded_rgb = np.full((H, W, 3), PAPER_RIM_HEX, dtype=np.float32)
    padded_rgb[pad:pad + h, pad:pad + w] = np.asarray(rgb_crop, dtype=np.float32)

    # Smooth distance-field paper rim (5px outward from foreground silhouette).
    fg_bin = padded_alpha >= 0.45
    dist_out = ndimage.distance_transform_edt(~fg_bin)
    rim_alpha = np.clip((rim_px + 0.7 - dist_out) / 1.4, 0.0, 1.0)
    # Softly blend outer edge of rim for crisp anti-aliased paper edge.
    rim_alpha = np.maximum(rim_alpha, padded_alpha)

    # Soft drop shadow offset down-right by (4, 6) px.
    shadow_src = Image.fromarray(np.clip(rim_alpha * 255.0, 0, 255).astype(np.uint8))
    shadow_blur = shadow_src.filter(ImageFilter.GaussianBlur(radius=6.0))
    shadow_canvas = Image.new("L", (W, H), 0)
    shadow_canvas.paste(shadow_blur, (4, 6))
    shadow_a = (np.asarray(shadow_canvas, dtype=np.float32) / 255.0) * 0.42

    # Composite: shadow (dark warm charcoal) -> paper rim (#faf4e8) -> subject art.
    out_rgb = np.zeros((H, W, 3), dtype=np.float32)
    out_a = np.zeros((H, W), dtype=np.float32)

    # Base shadow
    shadow_col = np.array([22.0, 18.0, 16.0], dtype=np.float32)
    out_rgb[:] = shadow_col
    out_a[:] = shadow_a

    # Paper sticker layer (rim + interior paper backing behind semi-transparent edges)
    sticker_rgb = (
        padded_rgb * padded_alpha[..., None]
        + np.array(PAPER_RIM_HEX, dtype=np.float32) * (1.0 - padded_alpha[..., None])
    )

    # Alpha-over compositing: sticker over shadow
    inv_s = 1.0 - rim_alpha
    new_a = rim_alpha + out_a * inv_s
    safe_a = np.where(new_a > 1e-5, new_a, 1.0)
    new_rgb = (sticker_rgb * rim_alpha[..., None] + out_rgb * (out_a * inv_s)[..., None]) / safe_a[..., None]

    rgba = np.zeros((H, W, 4), dtype=np.uint8)
    rgba[..., :3] = np.clip(new_rgb, 0, 255).astype(np.uint8)
    rgba[..., 3] = np.clip(new_a * 255.0, 0, 255).astype(np.uint8)

    # Trim fully transparent bounds with a 2px breathing margin.
    nz_y, nz_x = np.where(rgba[..., 3] > 2)
    tx0 = max(0, int(nz_x.min()) - 2)
    ty0 = max(0, int(nz_y.min()) - 2)
    tx1 = min(W, int(nz_x.max()) + 3)
    ty1 = min(H, int(nz_y.max()) + 3)
    return Image.fromarray(rgba[ty0:ty1, tx0:tx1], mode="RGBA")


def build_originals() -> dict[str, Image.Image]:
    """Crop and resize all 15 original artworks into ``assets/art/originals/``."""
    ORIG_DIR.mkdir(parents=True, exist_ok=True)
    originals: dict[str, Image.Image] = {}

    def save_orig(name: str, im: Image.Image) -> Image.Image:
        out = resize_max(im.convert("RGB"), MAX_ORIGINAL_DIM)
        out.save(ORIG_DIR / f"{name}.png", optimize=True)
        originals[name] = out
        return out

    # 1. avatar (150x150 -> smooth 400x400 with gentle sharpening)
    av = Image.open(RAW_DIR / "avatar.jpg").convert("RGB")
    av = av.resize((400, 400), Image.Resampling.LANCZOS)
    av = av.filter(ImageFilter.UnsharpMask(radius=1.2, percent=55, threshold=2))
    av.save(ORIG_DIR / "avatar.png", optimize=True)
    originals["avatar"] = av

    # 2. frog (1000x1000 clean square)
    save_orig("frog", Image.open(RAW_DIR / "frog.jpg"))

    # 3. daisies (crop sketchbook inner painted square + date 27.05.25, no black desk/spiral)
    daisies = Image.open(RAW_DIR / "daisies.jpg")
    save_orig("daisies", crop_pct(daisies, 0.125, 0.145, 0.855, 0.860))

    # 4. sardines (crop framed drawing + date 26.05.25, remove outer desk/edges)
    sardines = Image.open(RAW_DIR / "sardines.jpg")
    save_orig("sardines", crop_pct(sardines, 0.085, 0.028, 0.875, 0.985))

    # 5. beetle (clean ink study on paper)
    beetle = Image.open(RAW_DIR / "beetle.jpg")
    save_orig("beetle", crop_pct(beetle, 0.04, 0.015, 0.96, 0.99))

    # 6. house (crop out left sardines page & right orange margin)
    house = Image.open(RAW_DIR / "house.jpg")
    save_orig("house", crop_pct(house, 0.172, 0.008, 0.848, 0.985))

    # 7. plant_man (1080x1080 clean square)
    save_orig("plant_man", Image.open(RAW_DIR / "plant_man.jpg"))

    # 8. sheep (crop out black top border, left gutter, right edge, and fingers at bottom-left)
    sheep = Image.open(RAW_DIR / "sheep.jpg")
    save_orig("sheep", crop_pct(sheep, 0.075, 0.060, 0.930, 0.880))

    # 9. skull (crop out red notebook cover & dark desk)
    skull = Image.open(RAW_DIR / "skull.jpg")
    save_orig("skull", crop_pct(skull, 0.028, 0.055, 0.982, 0.945))

    # 10. lighthouse (crop inside red notebook edges & rug)
    lh = Image.open(RAW_DIR / "lighthouse.jpg")
    save_orig("lighthouse", crop_pct(lh, 0.088, 0.015, 0.930, 0.972))

    # 11. doodle_spread (crop cleanly to the open sketchbook spread below IG caption)
    doodle = Image.open(RAW_DIR / "doodle_spread.jpg")
    save_orig("doodle_spread", crop_pct(doodle, 0.004, 0.260, 0.982, 0.692))

    # 12. misty_pines (crop inside paper sheet, removing dark surface on left)
    pines = Image.open(RAW_DIR / "misty_pines.jpg")
    save_orig("misty_pines", crop_pct(pines, 0.055, 0.025, 0.960, 0.990))

    # 13. clover_fish (crop sketchbook + surrounding clover)
    clover = Image.open(RAW_DIR / "clover_fish.jpg")
    save_orig("clover_fish", crop_pct(clover, 0.03, 0.26, 0.97, 0.78))

    # 14. forest_ink (crop cleanly to open sketchbook spread without black table)
    forest = Image.open(RAW_DIR / "forest_ink.jpg")
    save_orig("forest_ink", crop_pct(forest, 0.055, 0.095, 0.925, 0.875))

    # 15. portrait_veil (1440x1800 clean portrait)
    save_orig("portrait_veil", Image.open(RAW_DIR / "portrait_veil.jpg"))

    return originals


# --- Per-artwork silhouette cutout extractors ---

def cutout_avatar() -> Image.Image:
    av = Image.open(ORIG_DIR / "avatar.png").convert("RGB")
    w, h = av.size
    yy, xx = np.ogrid[:h, :w]
    cx, cy = w * 0.5, h * 0.5
    r = min(w, h) * 0.455
    dist = np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2)
    alpha = np.clip((r + 0.8 - dist) / 1.6, 0.0, 1.0).astype(np.float32)
    return apply_paper_cutout(av, alpha, max_dim=440)


def cutout_frog() -> Image.Image:
    im = Image.open(RAW_DIR / "frog.jpg").convert("RGB")
    arr = np.asarray(im, dtype=np.float32)
    # Olive background median color sampled from top corners
    bg_samples = np.concatenate([
        arr[:40, :40].reshape(-1, 3),
        arr[:40, -40:].reshape(-1, 3),
    ], axis=0)
    bg_med = np.median(bg_samples, axis=0)
    dist = np.linalg.norm(arr - bg_med[None, None, :], axis=2)

    # Flood-fill olive background from image borders.
    bg_cand = dist < 26.0
    bg = flood_fill_edges(bg_cand)
    fg = ~bg
    # Trim thin isolated paint splatters far from the frog body while keeping grass near feet.
    fg = keep_largest_components(fg, min_area_ratio=0.045)
    alpha = smooth_mask(fg, close_r=2, open_r=2, blur_sigma=0.8)
    return apply_paper_cutout(im, alpha, max_dim=620)


def cutout_plant_man() -> Image.Image:
    im = Image.open(RAW_DIR / "plant_man.jpg").convert("RGB")
    arr = np.asarray(im, dtype=np.float32)
    h, w, _ = arr.shape
    r, g, b = arr[..., 0], arr[..., 1], arr[..., 2]

    # Mask out dusty-rose "PLANT" & "MAN" lettering and bottom-right signature.
    keep_roi = np.ones((h, w), dtype=bool)
    keep_roi[:int(0.32 * h), :int(0.415 * w)] = False
    keep_roi[:int(0.32 * h), int(0.585 * w):] = False
    keep_roi[int(0.87 * h):, int(0.84 * w):] = False

    # Teal strokes & shading have cooler hue (R noticeably lower than G/B) or darker luminance.
    teal_strength = np.maximum(g - r, b - r)
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    stroke = ((teal_strength > 8.0) | (lum < 215.0)) & keep_roi

    # Seal tiny breaks in teal outline to fill the meditating body & pots cleanly.
    st_close = np.ones((15, 15), dtype=bool)
    sealed = ndimage.binary_closing(stroke, structure=st_close)
    filled = ndimage.binary_fill_holes(sealed)
    # Trim dilation overshoot back to the outer ink edge while keeping filled interiors.
    filled = ndimage.binary_erosion(filled, structure=np.ones((5, 5), dtype=bool))
    fg = filled | stroke
    fg = keep_largest_components(fg, min_area_ratio=0.01)
    alpha = smooth_mask(fg, close_r=2, open_r=1, blur_sigma=0.8)
    return apply_paper_cutout(im, alpha, max_dim=640)


def cutout_beetle() -> Image.Image:
    im = Image.open(RAW_DIR / "beetle.jpg").convert("RGB")
    arr = np.asarray(im, dtype=np.float32)
    h, w, _ = arr.shape
    lum = 0.299 * arr[..., 0] + 0.587 * arr[..., 1] + 0.114 * arr[..., 2]

    # Guided ROI covering the rhinoceros beetle (horns, elytra, legs) while excluding
    # the faint hand/knuckle contour on the right, diagonal corner line, and date.
    roi = poly_mask((h, w), [
        (0.47, 0.02), (0.52, 0.03), (0.50, 0.16), (0.64, 0.15), (0.66, 0.34),
        (0.67, 0.41), (0.76, 0.42), (0.76, 0.49), (0.64, 0.51), (0.50, 0.48),
        (0.48, 0.67), (0.42, 0.69), (0.37, 0.78), (0.36, 0.95), (0.27, 0.94),
        (0.28, 0.80), (0.20, 0.79), (0.13, 0.72), (0.14, 0.58), (0.23, 0.42),
        (0.32, 0.34), (0.35, 0.18),
    ])

    ink = (lum < 198.0) & roi
    # Seal gaps along the beetle's thorax/legs so fill_holes solidifies the white carapace.
    yy, xx = np.ogrid[-11:12, -11:12]
    disk = (xx * xx + yy * yy) <= 11 * 11
    sealed = ndimage.binary_closing(ink, structure=disk)
    filled = ndimage.binary_fill_holes(sealed)
    # Erode back ~8px so outer horns & legs stay crisp rather than bloated.
    yy2, xx2 = np.ogrid[-7:8, -7:8]
    disk2 = (xx2 * xx2 + yy2 * yy2) <= 7 * 7
    fg = ndimage.binary_erosion(filled, structure=disk2) | ink
    fg = keep_largest_components(fg, min_area_ratio=0.05)
    alpha = smooth_mask(fg, close_r=3, open_r=1, blur_sigma=0.8)
    return apply_paper_cutout(im, alpha, max_dim=660)


def cutout_house() -> Image.Image:
    im = Image.open(RAW_DIR / "house.jpg").convert("RGB")
    arr = np.asarray(im, dtype=np.float32)
    h, w, _ = arr.shape
    r, g, b = arr[..., 0], arr[..., 1], arr[..., 2]
    lum = 0.299 * r + 0.587 * g + 0.114 * b

    # Hug the watercolor building silhouette (excluding sky margin, sardines page, orange edge).
    roi = poly_mask((h, w), [
        (0.255, 0.048), (0.630, 0.045), (0.640, 0.150), (0.755, 0.195),
        (0.750, 0.235), (0.805, 0.235), (0.812, 0.375), (0.822, 0.560),
        (0.785, 0.665), (0.822, 0.675), (0.832, 0.775), (0.790, 0.885),
        (0.715, 0.900), (0.710, 0.928), (0.505, 0.932), (0.255, 0.920),
        (0.252, 0.855), (0.212, 0.855), (0.215, 0.640), (0.248, 0.620),
        (0.250, 0.440), (0.248, 0.180),
    ])

    # Remove bright pale cream paper outside the building silhouette.
    sat = np.max(arr, axis=2) - np.min(arr, axis=2)
    painted = (lum < 195.0) | (sat > 14.0)
    fg = roi & (painted | ndimage.binary_fill_holes(painted & roi))
    fg = ndimage.binary_closing(fg, structure=np.ones((7, 7), dtype=bool))
    fg = ndimage.binary_fill_holes(fg)
    fg = keep_largest_components(fg, min_area_ratio=0.05)
    alpha = smooth_mask(fg, close_r=2, open_r=2, blur_sigma=0.8)
    return apply_paper_cutout(im, alpha, max_dim=680)


def cutout_scooter() -> Image.Image:
    im = Image.open(RAW_DIR / "house.jpg").convert("RGB")
    sub = crop_pct(im, 0.48, 0.76, 0.74, 0.95)
    arr = np.asarray(sub, dtype=np.float32)
    h, w, _ = arr.shape
    r, g, b = arr[..., 0], arr[..., 1], arr[..., 2]
    lum = 0.299 * r + 0.587 * g + 0.114 * b

    # Tight polygon tracing ONLY the red scooter (excluding bicycles behind the seat).
    roi = poly_mask((h, w), [
        (0.14, 0.56), (0.18, 0.45), (0.55, 0.42), (0.67, 0.36),
        (0.69, 0.22), (0.76, 0.22), (0.78, 0.34), (0.87, 0.50),
        (0.89, 0.66), (0.86, 0.80), (0.75, 0.80), (0.73, 0.68),
        (0.37, 0.70), (0.34, 0.82), (0.19, 0.82), (0.18, 0.64),
    ])

    redness = r - 0.5 * (g + b)
    scooter_px = ((redness > 18.0) | (lum < 85.0)) & roi
    sealed = ndimage.binary_closing(scooter_px, structure=np.ones((7, 7), dtype=bool))
    filled = ndimage.binary_fill_holes(sealed)
    fg = keep_largest_components(filled, min_area_ratio=0.05)
    alpha = smooth_mask(fg, close_r=2, open_r=1, blur_sigma=0.7)
    return apply_paper_cutout(sub, alpha, max_dim=440)


def cutout_daisies() -> Image.Image:
    im = Image.open(RAW_DIR / "daisies.jpg").convert("RGB")
    arr = np.asarray(im, dtype=np.float32)
    h, w, _ = arr.shape
    r, g, b = arr[..., 0], arr[..., 1], arr[..., 2]
    lum = 0.299 * r + 0.587 * g + 0.114 * b

    # Scalloped ROI following the 4 hero daisies strictly inside the painted square (0.16..0.84)
    # so zero cream sketchbook margin strip appears at the edges.
    roi = poly_mask((h, w), [
        # Top-left hero daisy
        (0.162, 0.34), (0.20, 0.23), (0.32, 0.175), (0.43, 0.21), (0.51, 0.28),
        # Top-right hero daisy
        (0.56, 0.21), (0.66, 0.168), (0.79, 0.18), (0.836, 0.27), (0.836, 0.42),
        # Center-right daisy
        (0.836, 0.53), (0.825, 0.65), (0.74, 0.72), (0.66, 0.72),
        # Bottom-center daisy
        (0.64, 0.81), (0.54, 0.836), (0.37, 0.836), (0.25, 0.815), (0.21, 0.71),
        # Left side back up
        (0.26, 0.60), (0.26, 0.52), (0.162, 0.46),
    ])

    dark_green_pocket = (g > r + 10.0) & (g > b + 14.0) & (lum < 120.0)
    bg_outside = (~roi) | flood_fill_edges((~roi) | dark_green_pocket)
    fg = ~bg_outside
    fg = keep_largest_components(fg, min_area_ratio=0.05)
    alpha = smooth_mask(fg, close_r=2, open_r=2, blur_sigma=0.9)
    return apply_paper_cutout(im, alpha, max_dim=640)


def cutout_sardines() -> Image.Image:
    im = Image.open(RAW_DIR / "sardines.jpg").convert("RGB")
    arr = np.asarray(im, dtype=np.float32)
    h, w, _ = arr.shape
    r, g, b = arr[..., 0], arr[..., 1], arr[..., 2]

    # Cut out the iconic front-row wide-eyed sardine duo + upper center sardine.
    trio_poly = poly_mask((h, w), [
        # Center-top sardine head & neck
        (0.56, 0.085), (0.64, 0.095), (0.695, 0.22), (0.715, 0.36),
        (0.695, 0.53),
        # Front-right sardine head & body
        (0.635, 0.54), (0.695, 0.62), (0.72, 0.78), (0.73, 0.935),
        # Smooth bottom curve across front duo
        (0.51, 0.945), (0.48, 0.935), (0.21, 0.945),
        # Front-left sardine body & head
        (0.24, 0.73), (0.31, 0.56), (0.40, 0.50), (0.45, 0.52),
        # Left side of center-top sardine
        (0.45, 0.36), (0.50, 0.16),
    ])

    # Only trim dark maroon outside the outer boundary (strictly dark & red-dominant).
    maroon_bg = (r > g + 14.0) & (r < 85.0) & (g < 55.0)
    outside = (~trio_poly) | flood_fill_edges((~trio_poly) | maroon_bg)
    fg = ~outside
    fg = keep_largest_components(fg, min_area_ratio=0.05)
    alpha = smooth_mask(fg, close_r=3, open_r=2, blur_sigma=0.8)
    return apply_paper_cutout(im, alpha, max_dim=640)


def cutout_sheep() -> Image.Image:
    im = Image.open(RAW_DIR / "sheep.jpg").convert("RGB")
    sub = crop_pct(im, 0.18, 0.58, 0.46, 0.74)
    arr = np.asarray(sub, dtype=np.float32)
    h, w, _ = arr.shape
    r, g, b = arr[..., 0], arr[..., 1], arr[..., 2]
    lum = 0.299 * r + 0.587 * g + 0.114 * b

    # Tight contour around the two grazing white sheep (trimming spiky shadow tail).
    sheep_roi = poly_mask((h, w), [
        (0.03, 0.42), (0.12, 0.18), (0.34, 0.16), (0.45, 0.34),
        (0.65, 0.28), (0.86, 0.18), (0.96, 0.32), (0.92, 0.58),
        (0.72, 0.77), (0.48, 0.85), (0.31, 0.81), (0.28, 0.66),
        (0.06, 0.63),
    ])

    pinkness = r - g
    white_wool = (lum > 140.0) & (pinkness < 20.0) & sheep_roi
    wool_zone = ndimage.binary_dilation(white_wool, structure=np.ones((5, 5), dtype=bool))
    legs_shadow = (lum < 110.0) & (pinkness < 15.0) & wool_zone & sheep_roi

    fg = white_wool | legs_shadow
    fg = keep_largest_components(fg, min_area_ratio=0.15)
    alpha = smooth_mask(fg, close_r=3, open_r=2, blur_sigma=0.8)
    return apply_paper_cutout(sub, alpha, max_dim=540)


def cutout_skull() -> Image.Image:
    im = Image.open(RAW_DIR / "skull.jpg").convert("RGB")
    arr = np.asarray(im, dtype=np.float32)
    h, w, _ = arr.shape
    lum = 0.299 * arr[..., 0] + 0.587 * arr[..., 1] + 0.114 * arr[..., 2]

    # Tight guided contour hugging the skull dome, pleated ruff collar, and brick plinth.
    statue_poly = poly_mask((h, w), [
        (0.69, 0.165), (0.76, 0.165), (0.815, 0.22), (0.825, 0.35),
        (0.915, 0.39), (0.935, 0.51), (0.895, 0.61), (0.845, 0.67),
        (0.835, 0.865), (0.645, 0.865), (0.640, 0.67), (0.575, 0.62),
        (0.555, 0.49), (0.580, 0.38), (0.655, 0.35), (0.655, 0.23),
    ])

    # Remove medium-dark shaded pencil background outside the lit statue edge.
    core = poly_mask((h, w), [
        (0.67, 0.20), (0.80, 0.20), (0.88, 0.45), (0.82, 0.85),
        (0.66, 0.85), (0.59, 0.46),
    ])
    shaded_bg = (lum < 152.0) & (~core)
    outside = (~statue_poly) | flood_fill_edges((~statue_poly) | shaded_bg)
    fg = ~outside
    fg = keep_largest_components(fg, min_area_ratio=0.1)
    alpha = smooth_mask(fg, close_r=3, open_r=2, blur_sigma=0.8)
    return apply_paper_cutout(im, alpha, max_dim=640)


def cutout_lighthouse() -> Image.Image:
    im = Image.open(RAW_DIR / "lighthouse.jpg").convert("RGB")
    arr = np.asarray(im, dtype=np.float32)
    h, w, _ = arr.shape
    lum = 0.299 * arr[..., 0] + 0.587 * arr[..., 1] + 0.114 * arr[..., 2]

    # Dramatic ink-wash cliff / beacon summit monolith (single connected silhouette).
    cliff_roi = poly_mask((h, w), [
        (0.47, 0.045), (0.58, 0.045), (0.68, 0.12), (0.79, 0.25),
        (0.89, 0.41), (0.95, 0.58), (0.94, 0.68), (0.76, 0.69),
        (0.56, 0.63), (0.40, 0.64), (0.31, 0.67), (0.30, 0.56),
        (0.37, 0.48), (0.43, 0.35), (0.44, 0.18),
    ])

    dark_ink = (lum < 148.0) & cliff_roi
    sealed = ndimage.binary_closing(dark_ink, structure=np.ones((15, 15), dtype=bool))
    filled = ndimage.binary_fill_holes(sealed)
    fg = (filled | dark_ink) & cliff_roi
    fg = keep_largest_components(fg, min_area_ratio=0.20)
    alpha = smooth_mask(fg, close_r=3, open_r=2, blur_sigma=0.9)
    return apply_paper_cutout(im, alpha, max_dim=660)


def render_contact_sheet(cutouts: dict[str, Image.Image]) -> None:
    """Render all cutouts onto a dark charcoal ``#2a2624`` inspection sheet."""
    cols = 4
    cell_w, cell_h = 380, 380
    names = list(cutouts.keys())
    rows = (len(names) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * cell_w, rows * cell_h), (42, 38, 36))
    draw = ImageDraw.Draw(sheet)

    for idx, name in enumerate(names):
        im = cutouts[name]
        w, h = im.size
        thumb = im.copy()
        thumb.thumbnail((cell_w - 36, cell_h - 56), Image.Resampling.LANCZOS)
        tw, th = thumb.size
        cx = (idx % cols) * cell_w + (cell_w - tw) // 2
        cy = (idx // cols) * cell_h + 36 + (cell_h - 56 - th) // 2
        sheet.paste(thumb, (cx, cy), thumb)
        label_x = (idx % cols) * cell_w + 16
        label_y = (idx // cols) * cell_h + 10
        draw.text((label_x, label_y), f"{name} ({w}x{h})", fill=(250, 244, 232))

    sheet.save(CONTACT_SHEET, optimize=True)


def main() -> None:
    CUT_DIR.mkdir(parents=True, exist_ok=True)
    originals = build_originals()
    print(f"Built {len(originals)} originals in {ORIG_DIR}")

    builders = {
        "frog": cutout_frog,
        "daisies": cutout_daisies,
        "sardines": cutout_sardines,
        "beetle": cutout_beetle,
        "house": cutout_house,
        "scooter": cutout_scooter,
        "plant_man": cutout_plant_man,
        "sheep": cutout_sheep,
        "skull": cutout_skull,
        "lighthouse": cutout_lighthouse,
        "avatar": cutout_avatar,
    }

    cutouts: dict[str, Image.Image] = {}
    for name, fn in builders.items():
        sticker = fn()
        sticker.save(CUT_DIR / f"{name}.png", optimize=True)
        cutouts[name] = sticker
        print(f"Cutout {name:12s} -> {sticker.size[0]}x{sticker.size[1]}")

    render_contact_sheet(cutouts)
    print(f"Saved contact sheet -> {CONTACT_SHEET}")


if __name__ == "__main__":
    main()
