//! The typed tree of the fixture notes as the ABI serializes it, checked against a golden file. Regenerate with
//! `cargo test -p reader-core --test golden-tree -- --ignored` after checking the new tree by hand.
mod common;
use common::fixture_files;
use reader_core::*;
use std::sync::Arc;

const FILES: [&str; 3] = ["README.md", "notes/Guide.md", "math.md"];

fn trees() -> serde_json::Value {
    let ws = Workspace::with_source("fixtures", Arc::new(MemSource::new(fixture_files()))).unwrap();
    FILES
        .iter()
        .map(|file| {
            (
                (*file).to_owned(),
                serde_json::to_value(&ws.read(file).unwrap().root).unwrap(),
            )
        })
        .collect::<serde_json::Map<_, _>>()
        .into()
}

#[test]
fn fixture_trees_match_the_golden_file() {
    let expected: serde_json::Value =
        serde_json::from_str(include_str!("../../../fixtures/expected-tree.json")).unwrap();
    assert_eq!(trees(), expected);
}

#[test]
#[ignore]
fn write_golden_tree() {
    std::fs::write(
        "../../fixtures/expected-tree.json",
        serde_json::to_string_pretty(&trees()).unwrap() + "\n",
    )
    .unwrap();
}
