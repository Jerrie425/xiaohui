"""Small, local MLX adapters for the pinned VoxCPM2-4bit checkpoint.

Only the last three DiT attention blocks are adapted. Audio, ASR transcripts,
and cached conditioning are not serialized in the adapter. The base weights
are always frozen. See docs/TRAINING.md for the training objective.
"""

from math import ceil, sqrt, isfinite
from pathlib import Path

import mlx.core as mx
import mlx.nn as nn
import mlx.optimizers as optim
from mlx.utils import tree_flatten

RANK = 8
BLOCKS = 3
PROJECTIONS = ("q_proj", "v_proj", "o_proj")
FORMAT = "xiaohui-voxcpm2-attn-v1"
BATCH = 16


class LowRank(nn.Module):
    def __init__(self, layer):
        super().__init__()
        # The pinned 4-bit model stores the selected DiT projections in BF16.
        if not isinstance(layer, nn.Linear) or layer.weight.ndim != 2:
            raise ValueError("unsupported projection")
        out_size, in_size = layer.weight.shape
        self.base = layer
        self.base.freeze()
        self.a = mx.random.normal((in_size, RANK)) / sqrt(in_size)
        self.b = mx.zeros((RANK, out_size))

    def __call__(self, x):
        adjustment = (x.astype(mx.float32) @ self.a) @ self.b
        value = self.base(x)
        return value + adjustment.astype(value.dtype)


def attach(model):
    if model.feat_decoder.mean_mode:
        raise ValueError("unsupported flow objective")
    estimator = model.feat_decoder.estimator
    estimator.freeze()
    layers = estimator.decoder.layers
    if len(layers) != 12 or model.patch_size != 4:
        raise ValueError("unsupported model")
    for block in layers[-BLOCKS:]:
        for name in PROJECTIONS:
            layer = getattr(block.self_attn, name)
            setattr(block.self_attn, name, LowRank(layer))
    trainable = dict(tree_flatten(estimator.trainable_parameters()))
    if len(trainable) != BLOCKS * len(PROJECTIONS) * 2 or any(
        not key.endswith((".a", ".b")) for key in trainable
    ):
        raise ValueError("invalid trainable set")
    return estimator


def load_adapter(model, path):
    """Load data-only weights. Reject mismatched keys, shape or bad values."""
    if Path(path).stat().st_size > 4_000_000:
        raise ValueError("adapter size")
    weights, meta = mx.load(str(path), format="safetensors", return_metadata=True)
    if meta.get("format") != FORMAT:
        raise ValueError("adapter format")
    estimator = attach(model)
    expected = dict(tree_flatten(estimator.trainable_parameters()))
    if expected.keys() != weights.keys():
        raise ValueError("adapter keys")
    for key, value in weights.items():
        if value.shape != expected[key].shape or value.dtype != mx.float32:
            raise ValueError("adapter shape")
        if not mx.all(mx.isfinite(value)).item():
            raise ValueError("non-finite adapter")
    estimator.load_weights(list(weights.items()), strict=False)
    mx.eval(estimator.trainable_parameters())


def encode(model, clip, text, ref):
    """Freeze a causal prefix. The current target patch is never an input."""
    target = model._encode_wav(str(clip), padding_mode="right")
    n, p, d = target.shape
    ids = model._tokenize(text) + [model.audio_start_token]
    if n < 2 or len(ids) > 240:
        raise ValueError("training clip")
    ref_ids, ref_audio, ref_text, ref_mask = model._make_ref_prefix(ref)
    tokens = mx.concatenate(
        [ref_ids, mx.array(ids, dtype=mx.int32), mx.zeros((n - 1,), dtype=mx.int32)]
    )[None]
    text_mask = mx.concatenate([ref_text, mx.ones((len(ids),)), mx.zeros((n - 1,))])
    audio_mask = mx.concatenate([ref_mask, mx.zeros((len(ids),)), mx.ones((n - 1,))])
    features = mx.concatenate([ref_audio, mx.zeros((len(ids), p, d)), target[:-1]])[
        None
    ]
    text_emb = model.base_lm.embed_tokens(tokens)
    config = model.args.lm_config
    if config.use_mup:
        text_emb = text_emb * config.scale_emb
    dtype = text_emb.dtype
    feature_emb = model.enc_to_lm_proj(model.feat_encoder(features.astype(dtype)))
    tm = text_mask[None, :, None].astype(dtype)
    am = audio_mask[None, :, None].astype(dtype)
    hidden, _ = model.base_lm(text_emb * tm + feature_emb * am)
    hidden = hidden * tm + model.fsq_layer(hidden) * am
    fusion = model.fusion_concat_proj(mx.concatenate([hidden, feature_emb * am], -1))
    residual, _ = model.residual_lm(fusion)
    mu = mx.concatenate(
        [model.lm_to_dit_proj(hidden[0, -n:]), model.res_to_dit_proj(residual[0, -n:])],
        axis=-1,
    )
    prev = features[0, -n:].transpose(0, 2, 1).astype(dtype)
    result = mu, prev, target.transpose(0, 2, 1).astype(mx.float32)
    mx.eval(*result)
    return result


def stack(rows):
    return tuple(mx.concatenate(list(items), axis=0) for items in zip(*rows))


def batch(data, ids):
    mu, prev, target = [v[ids] for v in data]
    z = mx.random.normal(target.shape)
    t = mx.random.uniform(low=0.025, high=0.975, shape=(len(ids),))
    noisy = target + t[:, None, None] * (z - target)
    return mu, prev, noisy.astype(mu.dtype), t, z - target


def objective(estimator, mu, prev, noisy, t, velocity):
    prediction = estimator(noisy, mu, t, prev, mx.zeros_like(t))
    return mx.mean(mx.square(prediction.astype(mx.float32) - velocity))


def fit(model, clips, reference, destination, report, *, seed=341):
    """Train on whole clips and select a checkpoint on separate held-out clips."""
    if len(clips) < 4:
        raise ValueError("need four clips")
    mx.random.seed(seed)
    ref = model._encode_wav(str(reference), padding_mode="right")
    train, holdout = [], []
    for i, (clip, text) in enumerate(clips):
        report("encoding", i, len(clips))
        # The reference is the first training clip. Keep it out of validation.
        dest = holdout if i % 5 == 3 else train
        dest.append(encode(model, clip, text, ref))
    data, val = stack(train), stack(holdout)
    mx.eval(data, val)
    count = data[0].shape[0]
    val_count = val[0].shape[0]
    estimator = attach(model)
    optimizer = optim.AdamW(learning_rate=0.00035, weight_decay=0.01)
    step_fn = nn.value_and_grad(estimator, objective)
    steps = max(48, min(480, ceil(count * 4 / BATCH)))
    # Cover the entire held-out recording set instead of just its first few
    # sentences. Reuse the same noise and times for every checkpoint.
    take = min(128, val_count)
    indices = mx.array(
        [(i * val_count + val_count // 2) // take for i in range(take)], dtype=mx.int32
    )
    validation = batch(val, indices)
    mx.eval(validation)

    def metric():
        v = float(objective(estimator, *validation).item())
        if not isfinite(v):
            raise ValueError("non-finite validation")
        return v

    baseline = metric()
    best = float("inf")
    winner = None
    best_step = 0
    report("training", 0, steps)
    for i in range(1, steps + 1):
        idx = mx.random.randint(0, count, (BATCH,))
        loss, grads = step_fn(estimator, *batch(data, idx))
        grads, _ = optim.clip_grad_norm(grads, max_norm=1.0)
        optimizer.update(estimator, grads)
        mx.eval(estimator.trainable_parameters(), optimizer.state, loss)
        if not isfinite(float(loss.item())):
            raise ValueError("non-finite loss")
        if i % 8 == 0 or i == steps:
            score = metric()
            if score < best:
                # MLX updates replace arrays rather than changing them in place.
                winner = dict(tree_flatten(estimator.trainable_parameters()))
                best, best_step = score, i
        if i % 2 == 0 or i == steps:
            report("training", i, steps)
    if not winner or not any(
        bool(mx.any(v != 0).item()) for k, v in winner.items() if k.endswith(".b")
    ):
        raise ValueError("empty update")
    mx.save_safetensors(str(destination), winner, metadata={"format": FORMAT})
    return {
        "format": FORMAT,
        "rank": RANK,
        "parameters": sum(int(v.size) for v in winner.values()),
        "steps": steps,
        "bestStep": best_step,
        "trainPatches": count,
        "validationPatches": val_count,
        "baseline": round(baseline, 6),
        "validation": round(best, 6),
    }
