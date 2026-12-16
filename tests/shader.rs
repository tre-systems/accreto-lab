#[test]
fn compute_shaders_are_valid_wgsl() {
    for source in [
        include_str!("../web/field.wgsl"),
        include_str!("../web/encounters.wgsl"),
    ] {
        let module = naga::front::wgsl::parse_str(source).unwrap();
        naga::valid::Validator::new(
            naga::valid::ValidationFlags::all(),
            naga::valid::Capabilities::empty(),
        )
        .validate(&module)
        .unwrap();
    }
}
