"""Conservative timing changes for single-channel, locally generated speech."""

import math
import re


def units(line):
    if re.search("[A-Za-z0-9]", line):
        return 0
    return len(re.findall(r"[\u3400-\u9fff]", line))


def factor(line, seconds, options, cadence=None):
    """Duration ratio. A longer result always means a slower preference."""
    direction = options.get("pace")
    if direction not in ("brisk", "easy") or not 0.65 <= seconds <= 37:
        return 1.0
    sign = 1 if direction == "easy" else -1
    limit = 0.115 if sign > 0 else 0.095
    amount = 0.078
    if options.get("prefer_pace"):
        amount = 0.103
    # A blind pair sits on either side of the same unmodified take.
    if options.get("paired"):
        return 1 + sign * 0.083
    count = units(line)
    if count >= 5 and options.get("adaptive_pace"):
        measured = options.get("rate10")
        observed = count / seconds
        if type(measured) is int and 23 <= measured <= 70:
            target = measured / 10
        elif cadence and cadence.get("speed"):
            target = cadence["speed"] / (1 + sign * amount)
        else:
            target = None
        if target:
            # An observation from another sentence can refine the amount,
            # never reverse the requested direction on this one.
            delta = sign * (observed / target - 1)
            amount = min(limit, max(0.041, amount * 0.55 + delta * 0.45))
    if seconds < 1.1:
        amount = min(amount, 0.055)
    return 1 + sign * amount


def overlap(x, rate, ratio):
    """Waveform-similarity overlap-add with a fixed start and an intact tail.

    Look for matching phases in a small neighbourhood of each analysis hop.
    Crossfade at waveform scale. No resampling, padding of pauses or pitch shift.
    """
    import numpy as np

    if (
        not 0.875 <= ratio <= 1.125
        or x.ndim != 1
        or rate < 8000
        or not np.isfinite(x).all()
    ):
        raise ValueError("invalid timing input")
    n = len(x)
    size = round(n * ratio)
    if n < 0.6 * rate or abs(size - n) < rate // 100:
        return x
    block = int(rate * 0.055)
    hop = int(rate * 0.031)
    search = int(rate * 0.012)
    out = np.empty(size, dtype=np.float32)
    out[:block] = x[:block]
    # Space the synthesis positions evenly. End on exactly the original tail.
    hops = math.ceil((size - block) / hop)
    prev = 0
    blend = {}
    for step in range(1, hops + 1):
        start = round((size - block) * step / hops)
        center = round((n - block) * step / hops)
        width = prev + block - start
        left = out[start : start + width]
        low, high = max(0, center - search), min(n - block, center + search)
        offset = center
        if step < hops and high > low:
            window = x[low : high + width]
            prod = np.correlate(window, left, "valid")
            squares = np.empty(len(window) + 1, dtype=np.float64)
            squares[0] = 0
            np.cumsum(window * window, dtype=np.float64, out=squares[1:])
            power = squares[width:] - squares[:-width]
            energy = float(left @ left)
            if energy > 1e-6:
                corr = prod / np.sqrt(power * energy + 1e-12)
                diff = (np.arange(len(corr)) + low - center) / search
                offset = low + int((corr - 0.075 * diff**2).argmax())
        if width not in blend:
            blend[width] = (
                np.sin(np.linspace(0, math.pi / 2, width, dtype=np.float32)) ** 2
            )
        t = blend[width]
        left += t * (x[offset : offset + width] - left)
        out[start + width : start + block] = x[offset + width : offset + block]
        prev = start
    return out
