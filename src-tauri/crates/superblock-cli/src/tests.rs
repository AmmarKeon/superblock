use super::*;
use std::fs;

struct Tree {
    base: PathBuf,
    data: PathBuf,
}

impl Tree {
    /// A small folder tree under the system temp folder, with its own app-data folder.
    fn new(name: &str) -> Tree {
        let base = std::env::temp_dir().join(format!("superblock-cli-test-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let put = |p: &str, kb: usize| {
            let f = base.join("tree").join(p);
            fs::create_dir_all(f.parent().unwrap()).unwrap();
            fs::write(f, vec![7u8; kb * 1024]).unwrap();
        };
        put("videos/a.mp4", 3000);
        put("videos/b.mp4", 2000);
        put("docs/report.pdf", 500);
        put("docs/old/notes.txt", 20);
        put("code/main.rs", 10);
        put("code/deep/er/x.bin", 700);
        let data = base.join("data");
        fs::create_dir_all(&data).unwrap();
        Tree { base, data }
    }
    fn root(&self) -> String {
        self.base.join("tree").to_string_lossy().into_owned()
    }
    fn env(&self) -> Env {
        Env { data_dir: Some(self.data.clone()), stdout_tty: false, stderr_tty: false }
    }
}

impl Drop for Tree {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.base);
    }
}

fn go(env: &Env, args: &[&str]) -> (i32, String, String) {
    let (mut out, mut err) = (Vec::new(), Vec::new());
    let argv: Vec<&str> = std::iter::once("superblock").chain(args.iter().copied()).collect();
    let code = run(argv, env, &mut out, &mut err);
    (code, String::from_utf8(out).unwrap(), String::from_utf8(err).unwrap())
}

fn json(env: &Env, args: &[&str]) -> Value {
    let (code, out, err) = go(env, args);
    assert_eq!(code, 0, "{args:?} failed: {err}");
    serde_json::from_str(&out).unwrap_or_else(|e| panic!("{args:?} did not print one JSON document: {e}\n{out}"))
}

/// A light structural check against `superblock schema`: every property the schema
/// requires is present, and every key printed is one the schema describes.
fn conforms(value: &Value, schema: &Value, defs: &Value, path: &str) {
    let schema = match schema.get("$ref").and_then(Value::as_str) {
        Some(r) => &defs[r.trim_start_matches("#/$defs/")],
        None => schema,
    };
    if let (Some(props), Some(obj)) = (schema.get("properties").and_then(Value::as_object), value.as_object()) {
        for k in obj.keys() {
            assert!(props.contains_key(k), "{path}: `{k}` is printed but not in the schema");
        }
        for r in schema.get("required").and_then(Value::as_array).into_iter().flatten() {
            let r = r.as_str().unwrap();
            assert!(obj.contains_key(r), "{path}: `{r}` is required by the schema but missing");
        }
        for (k, v) in obj {
            conforms(v, &props[k], defs, &format!("{path}.{k}"));
        }
    }
    if let (Some(items), Some(arr)) = (schema.get("items"), value.as_array()) {
        for (i, v) in arr.iter().enumerate().take(3) {
            conforms(v, items, defs, &format!("{path}[{i}]"));
        }
    }
}

fn check_schema(cmd: &str, v: &Value) {
    let doc = schema_doc();
    let s = &doc["outputs"][cmd];
    assert!(s.is_object(), "no schema for {cmd}");
    assert_eq!(v["schema"], 1);
    conforms(v, s, &s["$defs"], cmd);
}

#[test]
fn every_query_prints_json_that_matches_the_schema() {
    let t = Tree::new("shapes");
    let (env, root) = (t.env(), t.root());
    check_schema("scan", &json(&env, &["scan", &root, "--no-history"]));
    check_schema("top", &json(&env, &["top", &root]));
    check_schema("top", &json(&env, &["top", &root, "--rank", "type:video", "--mode", "all"]));
    check_schema("ls", &json(&env, &["ls", &root]));
    check_schema("show", &json(&env, &["show", &root]));
    check_schema("types", &json(&env, &["types", &root]));
    check_schema("age", &json(&env, &["age", &root]));
    check_schema("growth", &json(&env, &["growth", &root]));
    check_schema("report", &json(&env, &["report", &root]));
    check_schema("drives", &json(&env, &["drives"]));
    check_schema("trash", &json(&env, &["trash", &root]));
    let s = json(&env, &["schema"]);
    assert!(s["outputs"].as_object().unwrap().len() >= 10);
}

#[test]
fn top_ranks_by_size_and_respects_limit_and_fields() {
    let t = Tree::new("top");
    let (env, root) = (t.env(), t.root());
    let v = json(&env, &["top", &root, "--mode", "all", "--limit", "2", "--fields", "name,size"]);
    let rows = v["rows"].as_array().unwrap();
    assert_eq!(rows.len(), 2);
    assert_eq!(rows[0].as_object().unwrap().len(), 2);
    assert_eq!(rows[0]["path"], Value::Null);
    assert!(rows[0]["name"].as_str().unwrap().ends_with("tree"));
    assert_eq!(rows[0]["size"], (3000 + 2000 + 500 + 20 + 10 + 700) * 1024);
    assert!(v["matched"].as_u64().unwrap() > 2);
    let (code, _, err) = go(&env, &["top", &root, "--fields", "nope"]);
    assert_eq!(code, EXIT_BAD_ARGUMENTS);
    assert!(err.contains("\"code\":\"bad_arguments\""), "{err}");
    let v = json(&env, &["top", &root, "--mode", "all", "--min-size", "1MB"]);
    assert!(v["rows"].as_array().unwrap().iter().all(|r| r["size"].as_u64().unwrap() >= 1 << 20));
}

#[test]
fn a_saved_scan_answers_exactly_like_scanning_the_target() {
    let t = Tree::new("saved");
    let (env, root) = (t.env(), t.root());
    let file = t.base.join("t.sbscan");
    let f = file.to_string_lossy().into_owned();
    let scan = json(&env, &["scan", &root, "--save", &f, "--no-history"]);
    assert_eq!(scan["saved"].as_str().map(Path::new).map(|p| p.is_file()), Some(true));
    // Nothing is written next to the scan file or in the history when asked not to.
    assert!(!t.data.join("snapshots").exists());
    let strip = |mut v: Value| {
        let o = v.as_object_mut().unwrap();
        o.remove("from");
        o.remove("scanned_at"); // each live scan is a new moment
        v
    };
    let tree_dir = t.base.join("tree").join("docs").to_string_lossy().into_owned();
    for args in [
        vec!["top", "--mode", "all"],
        vec!["top", "--rank", "dormant"],
        vec!["types"],
        vec!["age"],
        vec!["report"],
        vec!["growth"],
    ] {
        let cmd = args[0];
        let mut live = vec![args[0], &root[..]];
        live.extend(&args[1..]);
        let mut old = vec![args[0], "--from", &f[..]];
        old.extend(&args[1..]);
        let (a, b) = (json(&env, &live), json(&env, &old));
        assert_eq!(strip(a), strip(b.clone()), "{cmd} differs between a scan and a saved scan");
        assert_eq!(b["from"].as_str().map(|s| s.ends_with("t.sbscan")), Some(true));
    }
    let direct = json(&env, &["ls", &tree_dir]);
    let saved = json(&env, &["ls", &tree_dir, "--from", &f]);
    // `depth` counts from the scan target, which differs when the folder is scanned on its own.
    let sizes = |v: &Value| v["rows"].as_array().unwrap().iter().map(|r| (r["path"].clone(), r["size"].clone())).collect::<Vec<_>>();
    assert_eq!(sizes(&direct), sizes(&saved));
    let show = json(&env, &["show", &tree_dir, "--from", &f]);
    assert_eq!(show["folder"]["size"], (500 + 20) * 1024);
}

#[test]
fn save_and_load_round_trip_and_refuse_newer_or_broken_files() {
    let t = Tree::new("roundtrip");
    let roots = vec![t.root()];
    let scan = scan::run(&roots, &[], &Progress::new());
    let header = Header {
        format: saved::FORMAT,
        superblock: "test".into(),
        scanned_at: scan.scanned_at,
        duration_ms: 1,
        root: scan.root.clone(),
        roots: scan.roots.clone(),
        skip_list: vec![],
        disk_total: None,
        disk_free: None,
        folders: scan.nodes.len() as u64,
    };
    let file = t.base.join("rt.sbscan");
    saved::save(&file, &header, &scan).unwrap();
    let (h2, s2) = saved::load(&file).unwrap();
    assert_eq!(h2, header);
    assert_eq!(s2.nodes.len(), scan.nodes.len());
    assert_eq!(s2.nodes[0].size, scan.nodes[0].size);
    assert_eq!(s2.nodes[0].age, scan.nodes[0].age);
    assert_eq!(s2.exts.len(), scan.exts.len());
    assert_eq!(s2.path_of(1), scan.path_of(1));

    let mut bytes = fs::read(&file).unwrap();
    bytes[7..11].copy_from_slice(&(saved::FORMAT + 1).to_le_bytes());
    let newer = t.base.join("newer.sbscan");
    fs::write(&newer, &bytes).unwrap();
    let err = saved::load(&newer).err().unwrap();
    assert_eq!(err.code, "newer_format");
    assert!(err.message.contains("newer Superblock"));

    let junk = t.base.join("junk.sbscan");
    fs::write(&junk, b"not a scan").unwrap();
    assert_eq!(saved::load(&junk).err().unwrap().code, "bad_file");

    let env = t.env();
    let (code, _, err) = go(&env, &["top", "--from", &newer.to_string_lossy()]);
    assert_eq!(code, EXIT_OTHER);
    assert!(err.contains("newer_format"));
}

#[test]
fn exit_codes() {
    let t = Tree::new("exit");
    let (env, root) = (t.env(), t.root());
    assert_eq!(go(&env, &["top", &root]).0, 0);
    let (code, _, err) = go(&env, &["top", &format!("{root}/does-not-exist")]);
    assert_eq!(code, EXIT_NOT_FOUND);
    assert!(err.contains("\"code\":\"not_found\""), "{err}");
    assert_eq!(go(&env, &["top", "--from", &format!("{root}/nope.sbscan")]).0, EXIT_NOT_FOUND);
    assert_eq!(go(&env, &["top"]).0, EXIT_BAD_ARGUMENTS);
    assert_eq!(go(&env, &["top", &root, "--rank", "weird"]).0, EXIT_BAD_ARGUMENTS);
    assert_eq!(go(&env, &["nonsense"]).0, EXIT_BAD_ARGUMENTS);
    assert_eq!(go(&env, &["top", &root, "--min-size", "lots"]).0, EXIT_BAD_ARGUMENTS);
    assert_eq!(go(&env, &["top", &root, "--from", "x.sbscan"]).0, EXIT_BAD_ARGUMENTS);
    let (code, out, _) = go(&env, &["--help"]);
    assert_eq!((code, out.contains("Usage")), (0, true));
    // A file is not a target.
    let file = t.base.join("tree").join("code").join("main.rs");
    assert_eq!(go(&env, &["top", &file.to_string_lossy()]).0, EXIT_BAD_ARGUMENTS);
}

#[test]
fn trash_does_nothing_without_confirm() {
    let t = Tree::new("trash");
    let (env, root) = (t.env(), t.root());
    let target = t.base.join("tree").join("docs");
    let p = target.to_string_lossy().into_owned();
    let v = json(&env, &["trash", &p]);
    assert_eq!(v["moved"], false);
    assert!(v["message"].as_str().unwrap().contains("Nothing was moved"));
    assert!(target.is_dir());
    assert_eq!(go(&env, &["trash", &format!("{root}/missing")]).0, EXIT_NOT_FOUND);
    // A whole drive is never moved, confirmed or not.
    let first = fsys::list_drives().into_iter().next().map(|d| d.root).unwrap_or_else(|| "/".into());
    assert_eq!(go(&env, &["trash", &first, "--confirm"]).0, EXIT_BAD_ARGUMENTS);
}

#[test]
fn scans_share_growth_history_with_the_app() {
    let t = Tree::new("history");
    let (env, root) = (t.env(), t.root());
    let first = json(&env, &["scan", &root]);
    assert_eq!(first["history_saved"], true);
    assert!(first["growth"].is_null());
    assert!(t.data.join("snapshots").is_dir());
    // `growth` reads history but writes nothing.
    let before = fs::read_dir(t.data.join("snapshots")).unwrap().count();
    let g = json(&env, &["growth", &root]);
    assert!(g["prev_at"].is_null() || g["prev_at"].as_i64().unwrap() <= first["scanned_at"].as_i64().unwrap());
    assert_eq!(fs::read_dir(t.data.join("snapshots")).unwrap().count(), before);
    let none = Env { data_dir: Some(t.base.join("elsewhere")), stdout_tty: false, stderr_tty: false };
    let v = json(&none, &["scan", &root, "--no-history"]);
    assert_eq!(v["history_saved"], false);
    assert!(!t.base.join("elsewhere").exists());
}

#[test]
fn report_is_compact_and_has_notes() {
    let t = Tree::new("report");
    let (env, root) = (t.env(), t.root());
    let (code, out, _) = go(&env, &["report", &root]);
    assert_eq!(code, 0);
    assert!(out.len() < 8_000, "report is {} bytes", out.len());
    let v: Value = serde_json::from_str(&out).unwrap();
    assert!(!v["notes"].as_array().unwrap().is_empty());
    assert_eq!(v["scanned"], (3000 + 2000 + 500 + 20 + 10 + 700) * 1024);
    assert_eq!(v["categories"][0]["key"], "video");
    for n in v["notes"].as_array().unwrap() {
        let n = n.as_str().unwrap().to_lowercase();
        for banned in ["dormant", "stale", "untouched"] {
            assert!(!n.contains(banned), "{n}");
        }
    }
}

#[test]
fn human_output_is_a_table_with_app_style_sizes() {
    let t = Tree::new("human");
    let root = t.root();
    let env = Env { data_dir: Some(t.data.clone()), stdout_tty: true, stderr_tty: true };
    let (code, out, _) = go(&env, &["top", &root, "--mode", "all"]);
    assert_eq!(code, 0);
    assert!(out.contains("5.9 MB") || out.contains("6.1 MB") || out.contains("MB"), "{out}");
    assert!(!out.trim_start().starts_with('{'));
    let (_, out, _) = go(&env, &["ls", &root]);
    assert!(out.contains("videos"), "{out}");
    let (_, out, _) = go(&env, &["top", &root, "--json"]);
    assert!(out.trim_start().starts_with('{'));
}

#[test]
fn finds_folders_by_path_in_a_scan() {
    let t = Tree::new("find");
    let roots = vec![t.root()];
    let scan = scan::run(&roots, &[], &Progress::new());
    let deep = t.base.join("tree").join("code").join("deep").join("er");
    let id = find_node(&scan, &deep.to_string_lossy()).expect("deep folder");
    assert_eq!(scan.path_of(id), deep.to_string_lossy().trim_end_matches(SEP));
    assert_eq!(find_node(&scan, &t.root()), Some(0));
    assert_eq!(find_node(&scan, &format!("{}{SEP}nope", t.root())), None);
    assert_eq!(find_node(&scan, &format!("{}-other", t.root())), None);
}

#[test]
fn sizes_parse_like_the_app_shows_them() {
    assert_eq!(parse_size("1GB").unwrap(), 1 << 30);
    assert_eq!(parse_size("1.5 MB").unwrap(), 3 << 19);
    assert_eq!(parse_size("500kb").unwrap(), 500 << 10);
    assert_eq!(parse_size("2048").unwrap(), 2048);
    assert_eq!(parse_size("1GiB").unwrap(), 1 << 30);
    assert!(parse_size("big").is_err());
}
