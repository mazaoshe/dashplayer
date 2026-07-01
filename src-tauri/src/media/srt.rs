use crate::db::models::SubtitleItemInsert;
use crate::error::{AppError, AppResult};

/// Parse an SRT timestamp like "00:01:23,456" into milliseconds.
fn parse_ts(s: &str) -> Option<i64> {
    let s = s.trim();
    // Accept both "," and "." as decimal separator
    let s = s.replace(',', ".");
    let parts: Vec<&str> = s.splitn(3, ':').collect();
    if parts.len() != 3 { return None; }
    let h: i64 = parts[0].trim().parse().ok()?;
    let m: i64 = parts[1].trim().parse().ok()?;
    let sec_parts: Vec<&str> = parts[2].splitn(2, '.').collect();
    let sec: i64 = sec_parts[0].trim().parse().ok()?;
    let ms: i64 = if sec_parts.len() == 2 {
        let frac = sec_parts[1];
        // Normalize to exactly 3 digits
        let padded = format!("{:0<3}", &frac[..frac.len().min(3)]);
        padded.parse().ok()?
    } else {
        0
    };
    Some(h * 3_600_000 + m * 60_000 + sec * 1_000 + ms)
}

pub fn parse_srt(subtitle_id: &str, content: &str) -> AppResult<Vec<SubtitleItemInsert>> {
    let mut items: Vec<SubtitleItemInsert> = Vec::new();

    // Normalize line endings and split into blocks by blank lines
    let content = content.replace("\r\n", "\n").replace('\r', "\n");
    let blocks: Vec<&str> = content.split("\n\n").collect();

    for block in blocks {
        let block = block.trim();
        if block.is_empty() { continue; }

        let mut lines = block.lines();

        // First line: sequence number
        let seq_line = match lines.next() { Some(l) => l.trim(), None => continue };
        let seq: i32 = match seq_line.parse() {
            Ok(n) => n,
            Err(_) => continue, // skip malformed block
        };

        // Second line: timecode "HH:MM:SS,mmm --> HH:MM:SS,mmm"
        let tc_line = match lines.next() { Some(l) => l.trim(), None => continue };
        let arrow_pos = match tc_line.find("-->") {
            Some(p) => p,
            None => continue,
        };
        let start_ms = match parse_ts(&tc_line[..arrow_pos]) {
            Some(v) => v,
            None => continue,
        };
        let end_ms = match parse_ts(&tc_line[arrow_pos + 3..]) {
            Some(v) => v,
            None => continue,
        };

        // Remaining lines: subtitle text (may be multi-line)
        let text: String = lines.collect::<Vec<_>>().join("\n").trim().to_string();
        if text.is_empty() { continue; }

        // Strip basic HTML tags like <i>, <b>, <u>, <font ...>
        let text = strip_html_tags(&text);

        items.push(SubtitleItemInsert {
            subtitle_id: subtitle_id.to_string(),
            seq,
            start_ms,
            end_ms,
            text,
            translation: None,
        });
    }

    if items.is_empty() {
        return Err(AppError::Config("SRT file contains no valid cues".into()));
    }

    Ok(items)
}

fn strip_html_tags(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut in_tag = false;
    for ch in s.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => in_tag = false,
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_ts() {
        assert_eq!(parse_ts("00:01:23,456"), Some(83_456));
        assert_eq!(parse_ts("01:00:00,000"), Some(3_600_000));
        assert_eq!(parse_ts("00:00:00,001"), Some(1));
    }

    #[test]
    fn test_basic_srt() {
        let srt = "1\n00:00:01,000 --> 00:00:03,000\nHello world\n\n2\n00:00:04,000 --> 00:00:06,000\nGoodbye\n";
        let items = parse_srt("sub1", srt).unwrap();
        assert_eq!(items.len(), 2);
        assert_eq!(items[0].start_ms, 1000);
        assert_eq!(items[0].end_ms, 3000);
        assert_eq!(items[0].text, "Hello world");
        assert_eq!(items[1].seq, 2);
    }

    #[test]
    fn test_strip_tags() {
        let srt = "1\n00:00:01,000 --> 00:00:02,000\n<i>Hello</i>\n";
        let items = parse_srt("sub1", srt).unwrap();
        assert_eq!(items[0].text, "Hello");
    }
}
