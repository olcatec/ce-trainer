"""Offline drape for the bedspread. Run with NumPy or Blender's Python.
Positions are millimetres in the same axes as the bedside scene. No
anatomical mesh is needed, only the support of the mattress and bedding.
"""

import sys
from pathlib import Path

import numpy as np

N, M = 54, 62
u, v = np.meshgrid(np.linspace(-1, 1, N + 1), np.linspace(0, 1, M + 1))


def falloff(x, w):
    return np.exp(-((x / w) ** 2))


def support(x, z):
    # Raised head section, waist and two legs.
    waist = 0.218 * falloff(x, 0.213) * falloff(z + 0.02, 0.238)
    axis = np.abs(x) - 0.105 - 0.018 * np.sin(z * 6)
    hip = 0.16 * falloff(axis, 0.132) * falloff(z - 0.089, 0.25)
    knee = 0.149 * falloff(axis, 0.108) * falloff(z - 0.39 - 0.063 * x, 0.21)
    calf = 0.101 * falloff(axis, 0.098) * falloff(z - 0.64, 0.178)
    foot = 0.195 * falloff(axis, 0.088) * falloff(z - 0.878 + 0.13 * x, 0.101)
    return 0.646 + np.maximum.reduce([waist, hip, knee, calf, foot])


# Start with a loose sheet above the support. Add a little asymmetry at the
# folded end and gather excess fabric along the sides and at the foot.
x = 0.486 * u - 0.048 * u**5
z = -0.017 + 1.037 * v + 0.012 * np.sin(3.5 * u + 6.1 * v) + 0.009 * u
y = (
    np.maximum(support(x, z), 0.84)
    + 0.018
    + 0.009 * np.sin(16 * u + 8 * v)
    + 0.007 * np.sin(23 * v + 6 * u)
)
p = np.stack([x, y, z], axis=-1)
prev = p.copy()
# Top edge spans the abdomen. Bottom and side edges tuck into the mattress.
edge = np.zeros_like(v)
edge[:, [0, -1]] = 1
edge[-1] = 1
pin = np.stack([x, 0.593 + 0.016 * np.sin(12 * v + u * 4), z], axis=-1)
pin[0, :, 1] = support(x[0], z[0]) + 0.014
pin[0, :, 2] -= 0.014
edge[0] = 0.88


def links():
    index = np.arange(p.size // 3).reshape(u.shape)
    groups = []
    for dx, dy, weight in [
        (1, 0, 1),
        (0, 1, 1),
        (1, 1, 0.67),
        (-1, 1, 0.67),
        (2, 0, 0.30),
        (0, 2, 0.30),
    ]:
        a = index[: M + 1 - dy, max(0, -dx) : N + 1 - max(0, dx)]
        b = index[dy:, max(0, dx) : N + 1 - max(0, -dx)]
        length = np.hypot(1.203 * dx / N, 1.167 * dy / M)
        groups.append((a.ravel(), b.ravel(), length, weight))
    return groups


springs = links()
for step in range(104):
    old = p.copy()
    p += 0.923 * (p - prev)
    prev = old
    p[:, :, 1] -= 0.0019
    for _ in range(6):
        correction = np.zeros_like(p)
        q = p.reshape(-1, 3)
        r = correction.reshape(-1, 3)
        for a, b, rest, w in springs:
            ab = q[b] - q[a]
            ab *= (w * (1 - rest / np.linalg.norm(ab, axis=1)))[:, None]
            r[a] += ab
            r[b] -= ab
        p += 0.132 * correction
        p += (pin - p) * edge[:, :, None] * 0.35
        x, y, z = p.transpose(2, 0, 1)
        floor = support(x, z)
        y[1:-1, 1:-1] = np.maximum(y[1:-1, 1:-1], floor[1:-1, 1:-1])
        np.clip(x, -0.448, 0.448, out=x)
        np.clip(z, -0.08, 1.021, out=z)

# A padded cover does not retain all the tiny creases of a thin sheet.
for _ in range(3):
    p[1:-1, 1:-1] = 0.56 * p[1:-1, 1:-1] + 0.11 * (
        p[2:, 1:-1] + p[:-2, 1:-1] + p[1:-1, 2:] + p[1:-1, :-2]
    )

# Smooth out flipped cells on the flat edges so the underside cannot poke
# through the top. Keep the simulated elevation and the central creases.
blend = 0.58 * np.clip((np.abs(u) - 0.49) / 0.22, 0, 1)
p[:, :, 0] += (0.438 * u - p[:, :, 0]) * blend
p[:, :, 2] += (-0.017 + 1.037 * v + 0.009 * u - p[:, :, 2]) * blend
out = Path(sys.argv[-1])
rows = np.rint(p * 1000).astype(int).reshape(M + 1, -1)
out.write_text(
    "[\n" + ",\n".join("  [" + ",".join(map(str, row)) + "]" for row in rows) + "\n]\n",
    encoding="ascii",
)
print(out, p.min(axis=(0, 1)), p.max(axis=(0, 1)))
