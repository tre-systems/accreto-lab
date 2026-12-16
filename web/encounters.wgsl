// Inclusive XY cell bounds. Rust packs four bytes into each word.
// One invocation builds one 32-protoplanet mask for one packet.
@group(0) @binding(0) var<storage, read> boxes: array<u32>;
@group(0) @binding(1) var<storage, read_write> masks: array<u32>;
@group(0) @binding(2) var<uniform> counts: vec2<u32>;

fn bounds(p: u32) -> vec4<u32> {
    return (vec4<u32>(p) >> vec4<u32>(0u, 8u, 16u, 24u)) & vec4<u32>(255u);
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
    let j = counts.x + id.x;
    if (j >= counts.y) { return; }
    let q = bounds(boxes[j]);
    let base = 32u * id.y;
    var hits = 0u;
    for (var i = base; i < min(base + 32u, counts.x); i++) {
        let p = bounds(boxes[i]);
        let overlap = all(p.xz <= q.yw) && all(q.xz <= p.yw);
        hits |= select(0u, 1u << (i - base), overlap);
    }
    masks[3u * id.x + id.y] = hits;
}
