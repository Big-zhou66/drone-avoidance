# -*- coding: utf-8 -*-
"""2.5D terrain: procedural height field on a regular grid."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np


@dataclass(frozen=True)
class TerrainConfig:
    """Parameters that fully determine a reproducible terrain."""

    size: int = 200              # cells per axis
    resolution: float = 2.0      # metres per cell
    extent: float = 200.0        # half-size in metres
    seed: int = 20261210

    base_weight: float = 44.0
    ridge_weight: float = 92.0
    peak_weight: float = 130.0
    peak_x: float = -60.0
    peak_z: float = -40.0
    peak_sigma: float = 80.0


def _hash2(ix: np.ndarray, iy: np.ndarray, seed: int) -> np.ndarray:
    n = (ix.astype(np.int64) * np.int64(73856093)) & np.int64(0xFFFFFFFF)
    n ^= (iy.astype(np.int64) * np.int64(19349663)) & np.int64(0xFFFFFFFF)
    n ^= (np.int64(seed) * np.int64(83492791)) & np.int64(0xFFFFFFFF)
    n = ((n ^ (n >> 13)) * np.int64(1274126177)) & np.int64(0xFFFFFFFF)
    n ^= n >> 16
    return (n & np.int64(0xFFFFFF)).astype(np.float64) / float(0xFFFFFF)


def _value_noise(x: np.ndarray, y: np.ndarray, seed: int) -> np.ndarray:
    xi = np.floor(x).astype(np.int64)
    yi = np.floor(y).astype(np.int64)
    xf = x - xi
    yf = y - yi
    v00 = _hash2(xi, yi, seed)
    v10 = _hash2(xi + 1, yi, seed)
    v01 = _hash2(xi, yi + 1, seed)
    v11 = _hash2(xi + 1, yi + 1, seed)
    ux = xf * xf * (3 - 2 * xf)
    uy = yf * yf * (3 - 2 * yf)
    a = v00 * (1 - ux) + v10 * ux
    b = v01 * (1 - ux) + v11 * ux
    return a * (1 - uy) + b * uy


def _fbm(x: np.ndarray, y: np.ndarray, seed: int, octaves: int = 5) -> np.ndarray:
    total = np.zeros_like(x, dtype=np.float64)
    amp, freq, norm = 1.0, 1.0, 0.0
    for o in range(octaves):
        total += amp * _value_noise(x * freq, y * freq, seed + o * 17)
        norm += amp
        amp *= 0.5
        freq *= 2.0
    return total / norm


class Terrain:
    """Regular height grid with bilinear lookup."""

    def __init__(self, cfg: TerrainConfig | None = None):
        self.cfg = cfg or TerrainConfig()
        c = self.cfg
        self.size = c.size
        self.res = c.resolution
        self.extent = c.extent

        self.xs = np.linspace(-c.extent, c.extent, c.size)
        self.gx, self.gz = np.meshgrid(self.xs, self.xs, indexing="ij")

        u = self.gx / 170.0
        v = self.gz / 170.0
        base = _fbm(u + 3.0, v - 2.0, c.seed)
        ridge_src = _fbm(u * 1.5 + 11.0, v * 1.5 - 6.0, c.seed + 101, octaves=4)
        ridge = np.clip(1.0 - np.abs(ridge_src * 2.0 - 1.0), 0, 1) ** 1.55
        falloff = np.exp(-(self.gx ** 2 + self.gz ** 2) / (2 * 224.0 ** 2))

        h = (base * c.base_weight + ridge * c.ridge_weight) * falloff + 3.0
        h += c.peak_weight * np.exp(
            -(((self.gx - c.peak_x) ** 2 + (self.gz - c.peak_z) ** 2) / (2 * c.peak_sigma ** 2))
        )
        h += 100.0 * np.exp(
            -(((self.gx - 110.0) ** 2 + (self.gz - 60.0) ** 2) / (2 * 60.0 ** 2))
        )
        h += 80.0 * np.exp(
            -(((self.gx - 20.0) ** 2 + (self.gz - 120.0) ** 2) / (2 * 50.0 ** 2))
        )

        # --- scenario v3: more peaks, a diagonal ridge wall with two gates ----
        h += 70.0 * np.exp(
            -(((self.gx + 135.0) ** 2 + (self.gz + 115.0) ** 2) / (2 * 48.0 ** 2))
        )
        h += 60.0 * np.exp(
            -(((self.gx - 150.0) ** 2 + (self.gz - 60.0) ** 2) / (2 * 42.0 ** 2))
        )

        # NW-SE ridge wall along z = -x; two passes (gates) keep it traversable
        wall_d = (self.gx + self.gz) / np.sqrt(2.0)
        wall = np.exp(-(wall_d / 26.0) ** 2)
        gate_a = np.exp(-(((self.gx + 80.0) ** 2 + (self.gz - 80.0) ** 2) / (2 * 24.0 ** 2)))
        gate_b = np.exp(-(((self.gx - 95.0) ** 2 + (self.gz + 95.0) ** 2) / (2 * 24.0 ** 2)))
        h += 96.0 * wall * (1.0 - 0.9 * gate_a) * (1.0 - 0.9 * gate_b)

        h -= h.min()
        self.heights = h.astype(np.float64)

        self.slope = np.sqrt(
            np.gradient(self.heights, c.resolution, axis=0) ** 2
            + np.gradient(self.heights, c.resolution, axis=1) ** 2
        )

    @property
    def resolution(self) -> float:
        return self.res

    # -- coordinate helpers -------------------------------------------------
    def index_of(self, x: float, z: float) -> tuple[int, int]:
        i = int(round((x + self.extent) / (2 * self.extent) * (self.size - 1)))
        j = int(round((z + self.extent) / (2 * self.extent) * (self.size - 1)))
        i = int(np.clip(i, 0, self.size - 1))
        j = int(np.clip(j, 0, self.size - 1))
        return i, j

    def height_at(self, x: float, z: float) -> float:
        """Bilinear interpolation."""
        fx = (x + self.extent) / (2 * self.extent) * (self.size - 1)
        fz = (z + self.extent) / (2 * self.extent) * (self.size - 1)
        fx = float(np.clip(fx, 0.0, self.size - 1.001))
        fz = float(np.clip(fz, 0.0, self.size - 1.001))
        i0, j0 = int(fx), int(fz)
        tx, tz = fx - i0, fz - j0
        h = self.heights
        return float(
            (h[i0, j0] * (1 - tx) + h[i0 + 1, j0] * tx) * (1 - tz)
            + (h[i0, j0 + 1] * (1 - tx) + h[i0 + 1, j0 + 1] * tx) * tz
        )

    def in_bounds(self, x: float, z: float) -> bool:
        return abs(x) <= self.extent and abs(z) <= self.extent

    def summary(self) -> dict:
        return {
            "size": self.size,
            "resolution": self.res,
            "extent": self.extent,
            "height_min": round(float(self.heights.min()), 2),
            "height_max": round(float(self.heights.max()), 2),
            "seed": self.cfg.seed,
        }