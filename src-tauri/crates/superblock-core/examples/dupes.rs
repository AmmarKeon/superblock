//! Headless duplicate search, for checking correctness and read speed on a real folder.
//!
//!   cargo run --release --example dupes -- D:\Photos [--min 1048576]
//!
//! Reads file contents (that is the point of duplicate finding) but changes nothing.
use superblock_core::{dupes, scan};

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let root = args.get(1).cloned().expect("usage: dupes <folder> [--min <bytes>]");
    let min: u64 = args.iter().position(|a| a == "--min").and_then(|i| args.get(i + 1)).and_then(|v| v.parse().ok()).unwrap_or(1 << 20);

    let s = scan::run_with(std::slice::from_ref(&root), &[], &scan::Progress::new(), scan::Options { index_min: min }, scan::now_unix());
    let input = dupes::Input::from_scan(&s, min);
    let est = dupes::estimate(&input);
    println!("{} indexed files; to compare: {} files, {:.2} GB (about {} s)", s.files.len(), est.files, est.bytes as f64 / 1e9, est.seconds);

    let progress = dupes::Progress::new();
    let t = std::time::Instant::now();
    let mut found = dupes::find(&input, &progress);
    let secs = t.elapsed().as_secs_f64();
    found.compute_folders(&s);
    let o = found.overview();
    println!(
        "{} sets, {} files, {:.2} GB could be freed; {} duplicate folders; {} unreadable",
        o.totals.sets,
        o.totals.files,
        o.totals.reclaimable as f64 / 1e9,
        o.totals.folders,
        o.unreadable
    );
    println!("read {:.2} GB in {:.2} s = {:.0} MB/s", found.bytes_read as f64 / 1e9, secs, found.bytes_read as f64 / 1e6 / secs.max(0.001));
}
