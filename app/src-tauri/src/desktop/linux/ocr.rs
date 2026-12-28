//! Text recognition through the installed Tesseract program.
use super::super::{
    programs::{as_user, executable},
    view::Line,
};
use image::{
    RgbImage,
    imageops::{FilterType, resize},
};
use std::{
    io::Write,
    process::{Command, Stdio},
    sync::OnceLock,
};

/// Installed language packs. Empty when Tesseract or its data is missing.
pub fn languages() -> Vec<String> {
    let Some(program) = executable("tesseract") else {
        return Vec::new();
    };
    let Ok(output) = as_user(Command::new(program).arg("--list-langs")).output() else {
        return Vec::new();
    };
    // The first line is a heading. "osd" detects page direction and reads no text.
    String::from_utf8_lossy(&output.stdout)
        .lines()
        .skip(1)
        .map(str::trim)
        .filter(|name| !name.is_empty() && *name != "osd")
        .map(str::to_owned)
        .collect()
}

pub fn recognize(image: &RgbImage) -> Vec<Line> {
    // shortcut: read once, so a language pack installed later needs a restart.
    static LANGUAGES: OnceLock<String> = OnceLock::new();
    let languages = LANGUAGES.get_or_init(|| languages().join("+"));
    if languages.is_empty() {
        return Vec::new();
    }
    // Tesseract expects print resolution and misreads small interface text at its real size.
    let (width, height) = image.dimensions();
    let larger = (width * height <= 2_000_000)
        .then(|| resize(image, width * 2, height * 2, FilterType::Triangle));
    let image = larger.as_ref().unwrap_or(image);
    run(image, languages)
        .map(|table| lines(&table, image.width(), image.height()))
        .unwrap_or_default()
}

// The picture goes through a pipe, so a private window never reaches the disk.
fn run(image: &RgbImage, languages: &str) -> Option<String> {
    let mut command = Command::new(executable("tesseract")?);
    let mut child = as_user(&mut command)
        .args(["stdin", "stdout", "-l", languages, "--psm", "11"])
        .args(["-c", "tessedit_create_tsv=1"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let mut input = child.stdin.take()?;
    let sent = write!(input, "P6\n{} {}\n255\n", image.width(), image.height())
        .and_then(|()| input.write_all(image.as_raw()));
    drop(input);
    let output = child.wait_with_output().ok()?;
    sent.ok()?;
    Some(String::from_utf8_lossy(&output.stdout).into_owned())
}

/// Joins Tesseract's word rows into lines with rectangles relative to the window.
fn lines(table: &str, width: u32, height: u32) -> Vec<Line> {
    let mut found: Vec<([u32; 4], String, [f32; 4])> = Vec::new();
    for row in table.lines() {
        // level page block paragraph line word left top width height confidence text
        let cells: Vec<&str> = row.splitn(12, '\t').collect();
        let [level, .., confidence, text] = cells[..] else {
            continue;
        };
        let number = |i: usize| cells[i].parse::<u32>().unwrap_or(0);
        if cells.len() != 12
            || level != "5"
            || text.trim().is_empty()
            || confidence.parse::<f32>().unwrap_or(0.) < 40.
        {
            continue;
        }
        let place = [number(1), number(2), number(3), number(4)];
        let [x, y, w, h] = [6, 7, 8, 9].map(|i| number(i) as f32);
        match found.last_mut().filter(|line| line.0 == place) {
            Some((_, line, edges)) => {
                line.push(' ');
                line.push_str(text.trim());
                *edges = [
                    edges[0].min(x),
                    edges[1].min(y),
                    edges[2].max(x + w),
                    edges[3].max(y + h),
                ];
            }
            None => found.push((place, text.trim().to_owned(), [x, y, x + w, y + h])),
        }
    }
    let (w, h) = (width as f32, height as f32);
    found
        .into_iter()
        .map(|(_, text, [left, top, right, bottom])| Line {
            text,
            rect: [left / w, top / h, (right - left) / w, (bottom - top) / h],
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn words_become_lines_with_relative_rectangles() {
        let table = "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext\n\
            1\t1\t0\t0\t0\t0\t0\t0\t200\t100\t-1\t\n\
            5\t1\t1\t1\t1\t1\t20\t10\t40\t10\t96.5\tOrder\n\
            5\t1\t1\t1\t1\t2\t70\t8\t30\t14\t91.0\t8427\n\
            5\t1\t1\t1\t2\t1\t20\t50\t20\t10\t12.0\tnoise\n\
            5\t1\t2\t1\t1\t1\t0\t90\t20\t10\t88.0\tReady\n";
        let lines = lines(table, 200, 100);
        assert_eq!(lines.len(), 2);
        assert_eq!(lines[0].text, "Order 8427");
        assert_eq!(lines[0].rect, [0.1, 0.08, 0.4, 0.14]);
        assert_eq!(lines[1].text, "Ready");
    }
}
