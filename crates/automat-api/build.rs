//! With the `embed-ui` feature, generates `$OUT_DIR/ui_assets.rs`: every file
//! of the built web UI (`frontend/dist`, or `Z8_UI_DIST`) as
//! `(path, include_bytes!(..))`, so the binary serves the editor on its own.

use std::path::{Path, PathBuf};
use std::{env, fs};

fn main() {
    build_docs();

    println!("cargo:rerun-if-env-changed=AUTOMAT_UI_DIST");
    println!("cargo:rerun-if-env-changed=Z8_UI_DIST");
    if env::var_os("CARGO_FEATURE_EMBED_UI").is_none() {
        return;
    }

    let dist = env::var_os("AUTOMAT_UI_DIST")
        .or_else(|| env::var_os("Z8_UI_DIST"))
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            Path::new(&env::var("CARGO_MANIFEST_DIR").unwrap()).join("../../frontend/dist")
        });
    let dist = dist.canonicalize().unwrap_or_else(|_| {
        panic!(
            "embed-ui: web UI not found at {}. Build it first with \
             `npm --prefix frontend ci && npm --prefix frontend run build`, \
             or point Z8_UI_DIST at a built copy.",
            dist.display()
        )
    });
    if !dist.join("index.html").is_file() {
        panic!("embed-ui: {} has no index.html", dist.display());
    }

    let mut files = Vec::new();
    collect(&dist, &dist, &mut files);
    files.sort();

    let mut out = String::from("pub static ASSETS: &[(&str, &[u8])] = &[\n");
    for (rel, abs) in &files {
        println!("cargo:rerun-if-changed={}", abs.display());
        // `{:?}` yields valid Rust string literals, escapes included.
        out.push_str(&format!(
            "    ({rel:?}, include_bytes!({:?})),\n",
            abs.display().to_string()
        ));
    }
    out.push_str("];\n");
    println!("cargo:rerun-if-changed={}", dist.display());

    let dest = Path::new(&env::var("OUT_DIR").unwrap()).join("ui_assets.rs");
    fs::write(dest, out).unwrap();
}

/// Files under `dir`, as (path relative to `root` with `/` separators, absolute path).
fn collect(root: &Path, dir: &Path, files: &mut Vec<(String, PathBuf)>) {
    for entry in fs::read_dir(dir).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
            println!("cargo:rerun-if-changed={}", path.display());
            collect(root, &path, files);
        } else {
            let rel = path.strip_prefix(root).unwrap();
            let rel = rel
                .components()
                .map(|c| c.as_os_str().to_string_lossy())
                .collect::<Vec<_>>()
                .join("/");
            files.push((rel, path));
        }
    }
}

/// Render the same guide used by the repository, including from a Cargo package.
fn build_docs() {
    let manifest = PathBuf::from(env::var_os("CARGO_MANIFEST_DIR").unwrap());
    let root_readme = manifest.join("../../README.md");
    let packaged_readme = manifest.join("automat-guide.md");
    let template = manifest.join("src/docs.html");
    println!("cargo:rerun-if-changed={}", template.display());
    let readme = if root_readme.is_file() && manifest.join("../../Cargo.toml").is_file() {
        root_readme
    } else {
        packaged_readme
    };
    println!("cargo:rerun-if-changed={}", readme.display());

    let source = fs::read_to_string(readme)
        .expect("read Automat guide")
        .replace("](crates/automat-api/docs-assets/", "](/docs/assets/");
    let template = fs::read_to_string(template).expect("read docs page template");
    let parser = pulldown_cmark::Parser::new_ext(&source, pulldown_cmark::Options::ENABLE_TABLES);
    let mut document = String::new();
    pulldown_cmark::html::push_html(&mut document, parser);
    let html = template.replace("<!-- README -->", &document);
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap()).join("automat-docs.html");
    fs::write(out, html).expect("write Automat documentation");
}
