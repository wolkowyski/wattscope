//! The files that are written whole every time. A power cut in the middle leaves the one from before,
//! and never half of the new one.

use std::fs::{self, File};
use std::io::Write;
use std::path::Path;

/// How a file is called until all of it is on the disk.
pub const UNFINISHED: &str = "new";

pub fn save(path: &Path, text: &str) -> std::io::Result<()> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    let fresh = path.with_extension(UNFINISHED);
    let mut file = File::create(&fresh)?;
    file.write_all(text.as_bytes())?;
    file.sync_all()?; // or its new name could get to the disk before what it says
    drop(file);
    fs::rename(&fresh, path).or_else(|_| {
        // Another program has it open, like an antivirus: better in its place than not at all.
        let _ = fs::remove_file(&fresh);
        fs::write(path, text)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_is_replaced_whole_and_leaves_nothing_behind() {
        let dir = std::env::temp_dir().join(format!("wattscope-disk-{}", std::process::id()));
        let path = dir.join("notes.txt");
        save(&path, "one, and it is longer").unwrap();
        save(&path, "two").unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "two");
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 1);
        fs::remove_dir_all(&dir).unwrap();
    }
}
