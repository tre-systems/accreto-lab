#[test]
fn field_shader_is_valid_wgsl() {
    let module = naga::front::wgsl::parse_str(include_str!("../web/field.wgsl")).unwrap();
    naga::valid::Validator::new(
        naga::valid::ValidationFlags::all(),
        naga::valid::Capabilities::empty(),
    )
    .validate(&module)
    .unwrap();
}
