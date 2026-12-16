// Ratio |a_planets(test) - a_planets(host)| / |a_star(test)| in the host plane.
struct View {
    dims: vec2<u32>,
    au: f32,
    count: u32,
}
@group(0) @binding(0) var<uniform> view: View;
@group(0) @binding(1) var<storage, read> planets: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read_write> field: array<f32>;

fn gravity(r: vec3<f32>) -> vec3<f32> {
    let inv = inverseSqrt(dot(r, r));
    return r * inv * inv * inv;
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
    if (any(id.xy >= view.dims)) { return; }
    let pixel = vec2<f32>(id.xy) + 0.5 - 0.5 * vec2<f32>(view.dims);
    let point = vec3<f32>(pixel.x, -pixel.y, 0.0) * view.au;
    var delta = vec3<f32>(0.0);
    for (var i = 0u; i < view.count; i++) {
        let p = planets[i];
        delta += p.w * (gravity(p.xyz - point) - gravity(p.xyz));
    }
    field[id.y * view.dims.x + id.x] = length(delta) * dot(point, point);
}
