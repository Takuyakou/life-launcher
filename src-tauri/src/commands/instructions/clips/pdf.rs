//! v1.8.0 C6: 「AI に渡す形でコピー」. Clips are written into a PDF (text you can select and
//! search, the saved pictures, the links) that is put on the clipboard as a file, the way the
//! spike showed claude.ai, ChatGPT and Gemini accept it.
//!
//! The text uses a Japanese system font (Yu Gothic, Meiryo or MS Gothic), embedded as a subset:
//! the glyphs that are used keep their numbers and the others are left empty. Pictures go in as
//! they are saved (JPEG as it is, PNG without transparency as its own compressed data); others
//! are named instead.

use super::model::{ClipItem, ClipKind, ClipMedia, ClipMediaKind, ClipPost};
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};

const PAGE_WIDTH: f32 = 595.0;
const PAGE_HEIGHT: f32 = 842.0;
const MARGIN: f32 = 48.0;
const BODY_SIZE: f32 = 10.5;
const SMALL_SIZE: f32 = 8.5;
const HEADING_SIZE: f32 = 12.5;
const TITLE_SIZE: f32 = 16.0;
const LINE_GAP: f32 = 1.55;
const IMAGE_MAX_WIDTH: f32 = 380.0;
const IMAGE_MAX_HEIGHT: f32 = 240.0;
/// v1.8.0 G2: how far a reply is set in under its post, and at most how deep.
const REPLY_INDENT: f32 = 18.0;
const REPLY_DEPTH_MAX: usize = 4;
/// A PDF holds at most this much picture data; more clips go into the next PDF.
pub const PDF_IMAGE_BYTES_MAX: u64 = 40 * 1024 * 1024;

// ---------------------------------------------------------------------------------------------
// TrueType
// ---------------------------------------------------------------------------------------------

fn u16_at(data: &[u8], offset: usize) -> Option<u16> {
    Some(u16::from_be_bytes([
        *data.get(offset)?,
        *data.get(offset + 1)?,
    ]))
}

fn i16_at(data: &[u8], offset: usize) -> Option<i16> {
    u16_at(data, offset).map(|value| value as i16)
}

fn u32_at(data: &[u8], offset: usize) -> Option<u32> {
    Some(u32::from_be_bytes([
        *data.get(offset)?,
        *data.get(offset + 1)?,
        *data.get(offset + 2)?,
        *data.get(offset + 3)?,
    ]))
}

/// One font of a TrueType file or collection (`glyf` outlines only).
pub struct TrueTypeFont {
    data: Vec<u8>,
    tables: BTreeMap<[u8; 4], (usize, usize)>,
    pub units_per_em: u16,
    num_glyphs: u16,
    long_loca: bool,
    num_h_metrics: u16,
    pub ascent: i16,
    pub descent: i16,
    bbox: [i16; 4],
    cmap: Option<(usize, u16)>,
}

impl TrueTypeFont {
    pub fn parse(data: Vec<u8>, index: usize) -> Result<Self, String> {
        let bad = || "the font file is not a TrueType font this build can embed".to_string();
        let start = if data.get(0..4) == Some(b"ttcf") {
            let count = u32_at(&data, 8).ok_or_else(bad)? as usize;
            if index >= count {
                return Err(bad());
            }
            u32_at(&data, 12 + 4 * index).ok_or_else(bad)? as usize
        } else {
            0
        };
        let num_tables = u16_at(&data, start + 4).ok_or_else(bad)? as usize;
        let mut tables = BTreeMap::new();
        for table in 0..num_tables {
            let record = start + 12 + 16 * table;
            let tag: [u8; 4] = data
                .get(record..record + 4)
                .ok_or_else(bad)?
                .try_into()
                .map_err(|_| bad())?;
            let offset = u32_at(&data, record + 8).ok_or_else(bad)? as usize;
            let length = u32_at(&data, record + 12).ok_or_else(bad)? as usize;
            if offset
                .checked_add(length)
                .is_none_or(|end| end > data.len())
            {
                return Err(bad());
            }
            tables.insert(tag, (offset, length));
        }
        for required in [
            b"head", b"hhea", b"maxp", b"hmtx", b"loca", b"glyf", b"cmap",
        ] {
            if !tables.contains_key(required) {
                return Err(bad());
            }
        }
        let head = tables[b"head"].0;
        let hhea = tables[b"hhea"].0;
        let maxp = tables[b"maxp"].0;
        let mut font = Self {
            units_per_em: u16_at(&data, head + 18).ok_or_else(bad)?.max(16),
            long_loca: i16_at(&data, head + 50).ok_or_else(bad)? == 1,
            bbox: [
                i16_at(&data, head + 36).ok_or_else(bad)?,
                i16_at(&data, head + 38).ok_or_else(bad)?,
                i16_at(&data, head + 40).ok_or_else(bad)?,
                i16_at(&data, head + 42).ok_or_else(bad)?,
            ],
            num_glyphs: u16_at(&data, maxp + 4).ok_or_else(bad)?,
            ascent: i16_at(&data, hhea + 4).ok_or_else(bad)?,
            descent: i16_at(&data, hhea + 6).ok_or_else(bad)?,
            num_h_metrics: u16_at(&data, hhea + 34).ok_or_else(bad)?.max(1),
            cmap: None,
            data,
            tables,
        };
        font.cmap = font.find_cmap();
        if font.cmap.is_none() {
            return Err(bad());
        }
        Ok(font)
    }

    fn table(&self, tag: &[u8; 4]) -> &[u8] {
        self.tables
            .get(tag)
            .map(|(offset, length)| &self.data[*offset..*offset + *length])
            .unwrap_or(&[])
    }

    /// The best Unicode subtable: (3,10) format 12, else (3,1) or (0,x) format 4.
    fn find_cmap(&self) -> Option<(usize, u16)> {
        let cmap = self.table(b"cmap");
        let count = u16_at(cmap, 2)? as usize;
        let mut best: Option<(usize, u16, u8)> = None;
        for index in 0..count {
            let record = 4 + 8 * index;
            let platform = u16_at(cmap, record)?;
            let encoding = u16_at(cmap, record + 2)?;
            let offset = u32_at(cmap, record + 4)? as usize;
            let format = u16_at(cmap, offset)?;
            let rank = match (platform, encoding, format) {
                (3, 10, 12) | (0, 4, 12) => 3,
                (3, 1, 4) => 2,
                (0, _, 4) => 1,
                _ => 0,
            };
            if rank > 0 && best.is_none_or(|(_, _, current)| rank > current) {
                best = Some((offset, format, rank));
            }
        }
        best.map(|(offset, format, _)| (offset, format))
    }

    pub fn glyph(&self, character: char) -> u16 {
        let code = character as u32;
        let Some((offset, format)) = self.cmap else {
            return 0;
        };
        let cmap = self.table(b"cmap");
        let lookup = || -> Option<u16> {
            if format == 12 {
                let groups = u32_at(cmap, offset + 12)? as usize;
                let (mut low, mut high) = (0usize, groups);
                while low < high {
                    let middle = (low + high) / 2;
                    let group = offset + 16 + 12 * middle;
                    let start = u32_at(cmap, group)?;
                    let end = u32_at(cmap, group + 4)?;
                    if code < start {
                        high = middle;
                    } else if code > end {
                        low = middle + 1;
                    } else {
                        return Some((u32_at(cmap, group + 8)? + (code - start)) as u16);
                    }
                }
                return None;
            }
            if code > 0xFFFF {
                return None;
            }
            let segments = (u16_at(cmap, offset + 6)? / 2) as usize;
            let ends = offset + 14;
            let starts = ends + 2 * segments + 2;
            let deltas = starts + 2 * segments;
            let ranges = deltas + 2 * segments;
            for segment in 0..segments {
                let end = u16_at(cmap, ends + 2 * segment)? as u32;
                if code > end {
                    continue;
                }
                let start = u16_at(cmap, starts + 2 * segment)? as u32;
                if code < start {
                    return None;
                }
                let delta = u16_at(cmap, deltas + 2 * segment)?;
                let range_offset = u16_at(cmap, ranges + 2 * segment)? as usize;
                if range_offset == 0 {
                    return Some((code as u16).wrapping_add(delta));
                }
                let at = ranges + 2 * segment + range_offset + 2 * (code - start) as usize;
                let glyph = u16_at(cmap, at)?;
                return Some(if glyph == 0 {
                    0
                } else {
                    glyph.wrapping_add(delta)
                });
            }
            None
        };
        lookup()
            .filter(|glyph| *glyph < self.num_glyphs)
            .unwrap_or(0)
    }

    pub fn advance(&self, glyph: u16) -> u16 {
        let hmtx = self.table(b"hmtx");
        let index = glyph.min(self.num_h_metrics - 1) as usize;
        u16_at(hmtx, 4 * index).unwrap_or(self.units_per_em / 2)
    }

    fn glyph_range(&self, glyph: u16) -> Option<(usize, usize)> {
        let loca = self.table(b"loca");
        let index = glyph as usize;
        let (start, end) = if self.long_loca {
            (
                u32_at(loca, 4 * index)? as usize,
                u32_at(loca, 4 * index + 4)? as usize,
            )
        } else {
            (
                u16_at(loca, 2 * index)? as usize * 2,
                u16_at(loca, 2 * index + 2)? as usize * 2,
            )
        };
        (start <= end && end <= self.table(b"glyf").len()).then_some((start, end))
    }

    /// The glyphs a composite glyph is built from.
    fn components(&self, glyph: u16) -> Vec<u16> {
        let Some((start, end)) = self.glyph_range(glyph) else {
            return Vec::new();
        };
        let glyf = &self.table(b"glyf")[start..end];
        if glyf.len() < 10 || i16_at(glyf, 0).unwrap_or(0) >= 0 {
            return Vec::new();
        }
        let mut out = Vec::new();
        let mut at = 10;
        while let (Some(flags), Some(component)) = (u16_at(glyf, at), u16_at(glyf, at + 2)) {
            out.push(component);
            at += 4 + if flags & 0x0001 != 0 { 4 } else { 2 };
            at += if flags & 0x0008 != 0 {
                2
            } else if flags & 0x0040 != 0 {
                4
            } else if flags & 0x0080 != 0 {
                8
            } else {
                0
            };
            if flags & 0x0020 == 0 || out.len() > 64 {
                break;
            }
        }
        out
    }

    /// A font file with only `used` glyphs (and the glyphs they are built from); every glyph keeps
    /// its number, so the PDF can name glyphs by number.
    pub fn subset(&self, used: &BTreeSet<u16>) -> Vec<u8> {
        let mut keep: BTreeSet<u16> = BTreeSet::new();
        let mut stack: Vec<u16> = used.iter().copied().chain([0]).collect();
        while let Some(glyph) = stack.pop() {
            if glyph < self.num_glyphs && keep.insert(glyph) {
                stack.extend(self.components(glyph));
            }
        }
        let glyf = self.table(b"glyf");
        let mut new_glyf: Vec<u8> = Vec::new();
        let mut loca: Vec<u8> = Vec::with_capacity(4 * (self.num_glyphs as usize + 1));
        for glyph in 0..self.num_glyphs {
            loca.extend_from_slice(&(new_glyf.len() as u32).to_be_bytes());
            if keep.contains(&glyph) {
                if let Some((start, end)) = self.glyph_range(glyph) {
                    new_glyf.extend_from_slice(&glyf[start..end]);
                    while !new_glyf.len().is_multiple_of(4) {
                        new_glyf.push(0);
                    }
                }
            }
        }
        loca.extend_from_slice(&(new_glyf.len() as u32).to_be_bytes());
        let mut head = self.table(b"head").to_vec();
        if head.len() >= 54 {
            head[8..12].copy_from_slice(&[0, 0, 0, 0]);
            head[50..52].copy_from_slice(&1i16.to_be_bytes());
        }
        // `post` version 3: no glyph names.
        let mut post = vec![0u8; 32];
        post[0..4].copy_from_slice(&0x0003_0000u32.to_be_bytes());
        let mut tables: Vec<([u8; 4], Vec<u8>)> = vec![
            (*b"glyf", new_glyf),
            (*b"head", head),
            (*b"hhea", self.table(b"hhea").to_vec()),
            (*b"hmtx", self.table(b"hmtx").to_vec()),
            (*b"loca", loca),
            (*b"maxp", self.table(b"maxp").to_vec()),
            (*b"post", post),
        ];
        for tag in [b"cvt ", b"fpgm", b"prep", b"OS/2"] {
            if self.tables.contains_key(tag) {
                tables.push((*tag, self.table(tag).to_vec()));
            }
        }
        tables.sort_by_key(|(tag, _)| *tag);
        write_sfnt(tables)
    }
}

fn checksum(data: &[u8]) -> u32 {
    data.chunks(4).fold(0u32, |sum, chunk| {
        let mut word = [0u8; 4];
        word[..chunk.len()].copy_from_slice(chunk);
        sum.wrapping_add(u32::from_be_bytes(word))
    })
}

fn write_sfnt(tables: Vec<([u8; 4], Vec<u8>)>) -> Vec<u8> {
    let count = tables.len() as u16;
    let mut power = 1u16;
    let mut log = 0u16;
    while power * 2 <= count {
        power *= 2;
        log += 1;
    }
    let mut out = Vec::new();
    out.extend_from_slice(&0x0001_0000u32.to_be_bytes());
    out.extend_from_slice(&count.to_be_bytes());
    out.extend_from_slice(&(power * 16).to_be_bytes());
    out.extend_from_slice(&log.to_be_bytes());
    out.extend_from_slice(&(count * 16 - power * 16).to_be_bytes());
    let mut offset = 12 + 16 * tables.len();
    let mut head_offset = None;
    for (tag, data) in &tables {
        out.extend_from_slice(tag);
        out.extend_from_slice(&checksum(data).to_be_bytes());
        out.extend_from_slice(&(offset as u32).to_be_bytes());
        out.extend_from_slice(&(data.len() as u32).to_be_bytes());
        if tag == b"head" {
            head_offset = Some(offset);
        }
        offset += data.len().div_ceil(4) * 4;
    }
    for (_, data) in &tables {
        out.extend_from_slice(data);
        while !out.len().is_multiple_of(4) {
            out.push(0);
        }
    }
    if let Some(head) = head_offset {
        let adjustment = 0xB1B0_AFBAu32.wrapping_sub(checksum(&out));
        out[head + 8..head + 12].copy_from_slice(&adjustment.to_be_bytes());
    }
    out
}

/// The Japanese font of this computer: Yu Gothic, Meiryo, MS Gothic or BIZ UD Gothic.
pub fn system_font() -> Result<TrueTypeFont, String> {
    let fonts = std::env::var_os("WINDIR")
        .map(|dir| PathBuf::from(dir).join("Fonts"))
        .unwrap_or_else(|| PathBuf::from(r"C:\Windows\Fonts"));
    for name in [
        "YuGothM.ttc",
        "YuGothR.ttc",
        "meiryo.ttc",
        "msgothic.ttc",
        "BIZ-UDGothicR.ttc",
    ] {
        if let Ok(data) = fs::read(fonts.join(name)) {
            if let Ok(font) = TrueTypeFont::parse(data, 0) {
                return Ok(font);
            }
        }
    }
    Err("no Japanese font to put in the PDF was found".to_string())
}

// ---------------------------------------------------------------------------------------------
// Pictures
// ---------------------------------------------------------------------------------------------

pub struct PdfImage {
    width: u32,
    height: u32,
    dictionary: String,
    data: Vec<u8>,
}

/// A JPEG as it is (DCTDecode). Width, height and color from its frame header.
fn jpeg_image(data: Vec<u8>) -> Option<PdfImage> {
    if data.get(0..2) != Some(&[0xFF, 0xD8]) {
        return None;
    }
    let mut at = 2;
    while at + 9 < data.len() {
        if data[at] != 0xFF {
            at += 1;
            continue;
        }
        let marker = data[at + 1];
        if marker == 0xD8 || marker == 0x01 || (0xD0..=0xD7).contains(&marker) || marker == 0xFF {
            at += if marker == 0xFF { 1 } else { 2 };
            continue;
        }
        let length = u16_at(&data, at + 2)? as usize;
        let is_frame = (0xC0..=0xCF).contains(&marker) && !matches!(marker, 0xC4 | 0xC8 | 0xCC);
        if is_frame {
            let height = u16_at(&data, at + 5)? as u32;
            let width = u16_at(&data, at + 7)? as u32;
            let components = *data.get(at + 9)?;
            let color = match components {
                1 => "/DeviceGray",
                3 => "/DeviceRGB",
                _ => return None,
            };
            if width == 0 || height == 0 {
                return None;
            }
            return Some(PdfImage {
                width,
                height,
                dictionary: format!(
                    "/Type /XObject /Subtype /Image /Width {width} /Height {height} /ColorSpace {color} /BitsPerComponent 8 /Filter /DCTDecode"
                ),
                data,
            });
        }
        at += 2 + length;
    }
    None
}

/// A PNG without transparency (gray, color or palette; not interlaced): its compressed
/// data goes in as it is, with the PNG predictors.
fn png_image(data: &[u8]) -> Option<PdfImage> {
    if data.get(0..8) != Some(b"\x89PNG\r\n\x1a\n") {
        return None;
    }
    let mut at = 8;
    let (mut width, mut height, mut color_type, mut depth) = (0u32, 0u32, 255u8, 0u8);
    let mut palette: Vec<u8> = Vec::new();
    let mut idat: Vec<u8> = Vec::new();
    while at + 8 <= data.len() {
        let length = u32_at(data, at)? as usize;
        let kind = data.get(at + 4..at + 8)?;
        let body = data.get(at + 8..at + 8 + length)?;
        match kind {
            b"IHDR" => {
                width = u32_at(body, 0)?;
                height = u32_at(body, 4)?;
                depth = *body.get(8)?;
                color_type = *body.get(9)?;
                if *body.get(12)? != 0 {
                    return None;
                }
            }
            b"PLTE" => palette = body.to_vec(),
            b"IDAT" => idat.extend_from_slice(body),
            b"IEND" => break,
            _ => {}
        }
        at += 12 + length;
    }
    if width == 0 || height == 0 || idat.is_empty() {
        return None;
    }
    let depth_ok = match color_type {
        0 => matches!(depth, 1 | 2 | 4 | 8 | 16),
        2 => matches!(depth, 8 | 16),
        3 => matches!(depth, 1 | 2 | 4 | 8),
        _ => false,
    };
    if !depth_ok {
        return None;
    }
    let (color, colors) = match color_type {
        0 => ("/DeviceGray".to_string(), 1),
        2 => ("/DeviceRGB".to_string(), 3),
        // v1.8.0 E1 (M-5): a palette is 1 to 256 colours of 3 bytes; any other length is not drawn.
        3 if !palette.is_empty() && palette.len().is_multiple_of(3) && palette.len() <= 768 => {
            let hex: String = palette.iter().map(|byte| format!("{byte:02X}")).collect();
            (
                format!("[/Indexed /DeviceRGB {} <{hex}>]", palette.len() / 3 - 1),
                1,
            )
        }
        _ => return None,
    };
    Some(PdfImage {
        width,
        height,
        dictionary: format!(
            "/Type /XObject /Subtype /Image /Width {width} /Height {height} /ColorSpace {color} /BitsPerComponent {depth} /Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors {colors} /BitsPerComponent {depth} /Columns {width} >>"
        ),
        data: idat,
    })
}

/// A picture saved in `media`: a plain file (not a link) with a safe name, at most 20MB.
pub fn load_media_image(media_dir: &Path, name: &str) -> Option<PdfImage> {
    if !super::is_safe_media_name(name) {
        return None;
    }
    let path = media_dir.join(name);
    let metadata = super::plain_media_file(media_dir, name)?;
    if !metadata.is_file() || metadata.len() > 20 * 1024 * 1024 {
        return None;
    }
    load_image(&path)
}

pub fn load_image(path: &Path) -> Option<PdfImage> {
    let data = fs::read(path).ok()?;
    if data.starts_with(&[0xFF, 0xD8]) {
        jpeg_image(data)
    } else {
        png_image(&data)
    }
}

// ---------------------------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------------------------

#[derive(Clone, Copy)]
enum Tone {
    Text,
    Muted,
    Link,
}

struct Page {
    content: String,
    images: Vec<usize>,
}

struct Writer<'a> {
    font: &'a TrueTypeFont,
    pages: Vec<Page>,
    y: f32,
    used: BTreeSet<u16>,
    to_unicode: BTreeMap<u16, char>,
    images: Vec<PdfImage>,
    /// v1.8.0 G2: the saved videos handed over next to the PDF (the file in `media` → the name
    /// it is handed over by).
    handed_videos: BTreeMap<String, String>,
}

impl<'a> Writer<'a> {
    fn new(font: &'a TrueTypeFont) -> Self {
        let mut writer = Self {
            font,
            pages: Vec::new(),
            y: 0.0,
            used: BTreeSet::new(),
            to_unicode: BTreeMap::new(),
            images: Vec::new(),
            handed_videos: BTreeMap::new(),
        };
        writer.new_page();
        writer
    }

    fn new_page(&mut self) {
        self.pages.push(Page {
            content: String::new(),
            images: Vec::new(),
        });
        self.y = PAGE_HEIGHT - MARGIN;
    }

    fn page(&mut self) -> &mut Page {
        self.pages.last_mut().expect("there is always a page")
    }

    fn room(&mut self, height: f32) {
        if self.y - height < MARGIN && self.y < PAGE_HEIGHT - MARGIN {
            self.new_page();
        }
    }

    fn width_of(&self, character: char, size: f32) -> f32 {
        let glyph = self.font.glyph(character);
        self.font.advance(glyph) as f32 * size / self.font.units_per_em as f32
    }

    /// Text in lines that fit, from `indent`. Japanese breaks anywhere; a line of Latin text
    /// breaks at its last space when it can.
    fn text(&mut self, text: &str, size: f32, tone: Tone, indent: f32) {
        let max = PAGE_WIDTH - 2.0 * MARGIN - indent;
        for paragraph in text.split('\n') {
            // A character the font has no glyph for (an emoji, say) is left out rather than
            // drawn as an empty box.
            let characters: Vec<char> = paragraph
                .chars()
                .filter(|character| !character.is_control())
                .filter(|character| *character == ' ' || self.font.glyph(*character) != 0)
                .collect();
            if characters.is_empty() {
                self.y -= size * LINE_GAP * 0.6;
                continue;
            }
            let mut start = 0;
            while start < characters.len() {
                let mut width = 0.0;
                let mut end = start;
                let mut last_space = None;
                while end < characters.len() {
                    let next = self.width_of(characters[end], size);
                    if width + next > max && end > start {
                        break;
                    }
                    if characters[end] == ' ' {
                        last_space = Some(end);
                    }
                    width += next;
                    end += 1;
                }
                // Closing punctuation stays at the end of the line it closes.
                while end < characters.len() && end > start && is_closing(characters[end]) {
                    end += 1;
                }
                if end < characters.len() {
                    if let Some(space) = last_space.filter(|space| *space > start) {
                        let latin = characters[start..end]
                            .iter()
                            .all(|character| character.is_ascii());
                        if latin || characters[end].is_ascii_alphanumeric() {
                            end = space + 1;
                        }
                    }
                }
                self.line(&characters[start..end], size, tone, indent);
                start = end;
            }
        }
    }

    fn line(&mut self, characters: &[char], size: f32, tone: Tone, indent: f32) {
        self.room(size * LINE_GAP);
        self.y -= size * LINE_GAP;
        let mut hex = String::with_capacity(characters.len() * 4);
        for character in characters {
            let glyph = self.font.glyph(*character);
            self.used.insert(glyph);
            self.to_unicode.entry(glyph).or_insert(*character);
            hex.push_str(&format!("{glyph:04X}"));
        }
        let color = match tone {
            Tone::Text => "0.1 0.1 0.1 rg",
            Tone::Muted => "0.42 0.42 0.42 rg",
            Tone::Link => "0.1 0.35 0.75 rg",
        };
        let x = MARGIN + indent;
        let y = self.y;
        self.page().content.push_str(&format!(
            "BT {color} /F1 {size:.1} Tf {x:.1} {y:.1} Td <{hex}> Tj ET\n"
        ));
    }

    fn gap(&mut self, height: f32) {
        self.y -= height;
    }

    fn rule(&mut self) {
        self.room(12.0);
        self.y -= 8.0;
        let (left, right, y) = (MARGIN, PAGE_WIDTH - MARGIN, self.y);
        self.page().content.push_str(&format!(
            "q 0.8 G 0.6 w {left:.1} {y:.1} m {right:.1} {y:.1} l S Q\n"
        ));
        self.y -= 10.0;
    }

    fn image(&mut self, image: PdfImage, indent: f32) {
        let max_width = (PAGE_WIDTH - 2.0 * MARGIN - indent).min(IMAGE_MAX_WIDTH);
        let scale = (max_width / image.width as f32)
            .min(IMAGE_MAX_HEIGHT / image.height as f32)
            .min(1.0);
        let (width, height) = (image.width as f32 * scale, image.height as f32 * scale);
        self.room(height + 6.0);
        self.y -= height + 6.0;
        let index = self.images.len();
        self.images.push(image);
        let (x, y) = (MARGIN + indent, self.y);
        let page = self.page();
        page.images.push(index);
        page.content.push_str(&format!(
            "q {width:.1} 0 0 {height:.1} {x:.1} {y:.1} cm /Im{index} Do Q\n"
        ));
    }

    fn media(&mut self, media: &ClipMedia, media_dir: &Path, indent: f32) {
        let picture = match media.kind {
            ClipMediaKind::Photo => media.file.as_ref(),
            _ => media.poster.as_ref(),
        };
        let loaded = picture.and_then(|name| load_media_image(media_dir, name));
        let loaded_picture = loaded.is_some();
        match loaded {
            Some(image) => self.image(image, indent),
            None => {
                if let Some(name) = picture {
                    self.text(
                        &format!("(画像: media/{name})"),
                        SMALL_SIZE,
                        Tone::Muted,
                        indent,
                    );
                }
            }
        }
        if media.kind != ClipMediaKind::Photo {
            // v1.8.0 G2: what the reader (an AI) can use: the kind and length, whether the picture
            // above is its first frame, and the name of the file handed over with the PDF. The
            // place in `media` means nothing to it, so it is not written.
            let label = if media.kind == ClipMediaKind::Gif {
                "GIF"
            } else {
                "動画"
            };
            let length = media
                .duration_ms
                .filter(|ms| *ms > 0)
                .map(|ms| format!(" {}", video_length(ms)))
                .unwrap_or_default();
            let mut parts = vec![format!("{label}{length}")];
            if loaded_picture {
                parts.push("上の画像は最初のコマ".to_string());
            }
            match &media.file {
                Some(file) => {
                    if let Some(handed) = self.handed_videos.get(file) {
                        parts.push(format!(
                            "{label}のファイルは「{handed}」として一緒に渡しています"
                        ));
                    }
                }
                None => parts.push(format!("{label}は保存していません: {}", media.remote_url)),
            }
            self.text(
                &format!("({})", parts.join("。")),
                SMALL_SIZE,
                Tone::Muted,
                indent,
            );
        }
    }

    fn post(&mut self, post: &ClipPost, media_dir: &Path, indent: f32, quoted: bool) {
        let heading = format!(
            "{} (@{}) · {}",
            post.author.name,
            post.author.screen_name,
            display_time(&post.created_at)
        );
        self.text(
            &heading,
            if quoted { BODY_SIZE } else { HEADING_SIZE },
            Tone::Text,
            indent,
        );
        if let Some(reply) = &post.reply_to {
            self.text(
                &format!("返信先: @{}", reply.screen_name),
                SMALL_SIZE,
                Tone::Muted,
                indent,
            );
        }
        let body = post.plain_text();
        if !body.trim().is_empty() {
            self.gap(2.0);
            self.text(body.trim_end(), BODY_SIZE, Tone::Text, indent);
        }
        if post.truncated {
            self.text(
                "(長文の途中まで。全文は元のポスト)",
                SMALL_SIZE,
                Tone::Muted,
                indent,
            );
        }
        for media in &post.media {
            self.media(media, media_dir, indent);
        }
        if let Some(poll) = &post.poll {
            let total: u64 = poll.options.iter().map(|option| option.votes).sum();
            for option in &poll.options {
                let percent = if total == 0 {
                    0.0
                } else {
                    option.votes as f64 * 100.0 / total as f64
                };
                self.text(
                    &format!("・{} {:.1}%({} 票)", option.label, percent, option.votes),
                    BODY_SIZE,
                    Tone::Text,
                    indent,
                );
            }
        }
        if let Some(card) = &post.card {
            if let Some(image) = &card.image {
                self.media(image, media_dir, indent);
            }
            let title = if card.title.is_empty() {
                &card.url
            } else {
                &card.title
            };
            self.text(&format!("リンク: {title}"), BODY_SIZE, Tone::Text, indent);
            self.text(&card.url, SMALL_SIZE, Tone::Link, indent);
        }
        if let Some(article) = &post.x_article {
            if let Some(cover) = &article.cover {
                self.media(cover, media_dir, indent);
            }
            self.text(
                &format!("X の記事: {}", article.title),
                BODY_SIZE,
                Tone::Text,
                indent,
            );
            if article.body.is_empty() {
                self.text(&article.preview, BODY_SIZE, Tone::Text, indent);
                self.text(
                    "(記事の書き出しだけ。全文は元の記事)",
                    SMALL_SIZE,
                    Tone::Muted,
                    indent,
                );
            } else {
                // v1.8.1 X1: the brought body, block by block.
                let mut number = 0;
                for block in &article.body {
                    if block.kind != "numbered" {
                        number = 0;
                    }
                    match block.kind.as_str() {
                        "heading" | "subheading" => {
                            self.gap(4.0);
                            self.text(&block.text, HEADING_SIZE, Tone::Text, indent);
                        }
                        "item" => {
                            self.text(&format!("・{}", block.text), BODY_SIZE, Tone::Text, indent)
                        }
                        "numbered" => {
                            number += 1;
                            self.text(
                                &format!("{number}. {}", block.text),
                                BODY_SIZE,
                                Tone::Text,
                                indent,
                            );
                        }
                        "quote" | "code" => {
                            self.text(&block.text, BODY_SIZE, Tone::Muted, indent + 12.0)
                        }
                        "rule" => self.gap(6.0),
                        // v1.8.1 X4: a video of the body as a post's video (its first frame).
                        "image" | "video" => {
                            if let Some(image) = &block.image {
                                self.media(image, media_dir, indent);
                            }
                        }
                        _ => self.text(&block.text, BODY_SIZE, Tone::Text, indent),
                    }
                }
            }
            self.text(&article.url, SMALL_SIZE, Tone::Link, indent);
        }
        if let Some(quote) = &post.quoted {
            self.gap(4.0);
            self.text("引用:", SMALL_SIZE, Tone::Muted, indent + 12.0);
            self.post(quote, media_dir, indent + 12.0, true);
        }
    }

    /// One clip. v1.8.0 G2: a reply to a clip above it in the same PDF is set in, under it.
    fn item(&mut self, item: &ClipItem, media_dir: &Path, indent: f32) {
        match (item.kind, &item.post, &item.article) {
            (ClipKind::Post, Some(post), _) => {
                self.post(post, media_dir, indent, false);
                self.gap(2.0);
                self.text(
                    &format!("元のポスト: {}", item.url),
                    SMALL_SIZE,
                    Tone::Link,
                    indent,
                );
            }
            (ClipKind::Article, _, Some(article)) => {
                self.text(&article.title, HEADING_SIZE, Tone::Text, indent);
                let mut meta = vec![article.site.clone()];
                if let Some(published) = &article.published_at {
                    meta.push(display_time(published));
                }
                self.text(&meta.join(" · "), SMALL_SIZE, Tone::Muted, indent);
                if let Some(image) = &article.image {
                    self.media(image, media_dir, indent);
                }
                let body: Vec<&String> = if article.paragraphs.is_empty() {
                    vec![&article.excerpt]
                } else {
                    article.paragraphs.iter().collect()
                };
                for paragraph in body {
                    self.gap(3.0);
                    self.text(paragraph, BODY_SIZE, Tone::Text, indent);
                }
                self.gap(2.0);
                self.text(
                    &format!("元の記事: {}", item.url),
                    SMALL_SIZE,
                    Tone::Link,
                    indent,
                );
            }
            _ => {
                self.text(&item.url, BODY_SIZE, Tone::Link, 0.0);
                self.text(
                    item.failure.as_deref().unwrap_or("取り込めませんでした"),
                    SMALL_SIZE,
                    Tone::Muted,
                    indent,
                );
            }
        }
        if item.favorite {
            self.text("お気に入り", SMALL_SIZE, Tone::Muted, indent);
        }
        self.rule();
    }
}

/// Characters a Japanese line does not start with.
fn is_closing(character: char) -> bool {
    "、。，．,.)）]］」』】〉》!！?？:：;；ー〜…‥ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮ"
        .contains(character)
}

/// `2026-12-09T13:31:33Z` → `2026-12-09 13:31 UTC`.
fn display_time(value: &str) -> String {
    // v1.8.0 E1 (H-3): `get` and not `[..]`, so a time with other letters in it (from a page or
    // a hand-edited clips.json) cannot cut a character in two and stop the program.
    match (value.get(..10), value.get(10..11), value.get(11..16)) {
        (Some(date), Some("T"), Some(time)) => format!("{date} {time} UTC"),
        _ => value.to_string(),
    }
}

/// v1.8.0 G2: a video's length, `0:42` or `1:02:03`.
fn video_length(ms: u64) -> String {
    let seconds = (ms + 500) / 1000;
    let (hours, minutes, seconds) = (seconds / 3600, seconds / 60 % 60, seconds % 60);
    if hours > 0 {
        format!("{hours}:{minutes:02}:{seconds:02}")
    } else {
        format!("{minutes}:{seconds:02}")
    }
}

fn utf16_hex(character: char) -> String {
    let mut units = [0u16; 2];
    character
        .encode_utf16(&mut units)
        .iter()
        .map(|unit| format!("{unit:04X}"))
        .collect()
}

/// One PDF of `items`, with `title` and the count on top.
pub fn render_pdf(
    font: &TrueTypeFont,
    title: &str,
    subtitle: &str,
    items: &[&ClipItem],
    media_dir: &Path,
    handed_videos: &BTreeMap<String, String>,
) -> Vec<u8> {
    let mut writer = Writer::new(font);
    writer.handed_videos = handed_videos.clone();
    writer.text(title, TITLE_SIZE, Tone::Text, 0.0);
    writer.text(subtitle, SMALL_SIZE, Tone::Muted, 0.0);
    writer.rule();
    // v1.8.0 G2: how deep each clip is under the ones above it in this PDF (its replies).
    let mut depth_of_post: BTreeMap<&str, usize> = BTreeMap::new();
    for item in items {
        let depth = item
            .post
            .as_ref()
            .and_then(|post| post.reply_to.as_ref())
            .and_then(|reply| depth_of_post.get(reply.id.as_str()))
            .map_or(0, |depth| (depth + 1).min(REPLY_DEPTH_MAX));
        if let Some(post) = &item.post {
            depth_of_post.insert(post.id.as_str(), depth);
        }
        writer.item(item, media_dir, depth as f32 * REPLY_INDENT);
    }

    let mut objects: Vec<Vec<u8>> = Vec::new();
    fn add(objects: &mut Vec<Vec<u8>>, object: Vec<u8>) -> usize {
        objects.push(object);
        objects.len()
    }
    let stream = |dictionary: &str, data: &[u8]| -> Vec<u8> {
        let mut out = format!("<< {dictionary} /Length {} >>\nstream\n", data.len()).into_bytes();
        out.extend_from_slice(data);
        out.extend_from_slice(b"\nendstream");
        out
    };

    let font_file = font.subset(&writer.used);
    let font_file_id = add(
        &mut objects,
        stream(&format!("/Length1 {}", font_file.len()), &font_file),
    );
    let scale = 1000.0 / font.units_per_em as f32;
    let [x_min, y_min, x_max, y_max] = font.bbox;
    let descriptor_id = add(&mut objects, format!(
        "<< /Type /FontDescriptor /FontName /LLCLIP+LifeLauncherClips /Flags 4 /FontBBox [{} {} {} {}] /ItalicAngle 0 /Ascent {} /Descent {} /CapHeight {} /StemV 80 /FontFile2 {font_file_id} 0 R >>",
        (x_min as f32 * scale) as i32,
        (y_min as f32 * scale) as i32,
        (x_max as f32 * scale) as i32,
        (y_max as f32 * scale) as i32,
        (font.ascent as f32 * scale) as i32,
        (font.descent as f32 * scale) as i32,
        (font.ascent as f32 * scale) as i32,
    ).into_bytes());
    let widths: String = writer
        .used
        .iter()
        .map(|glyph| {
            format!(
                "{glyph} [{}]",
                (font.advance(*glyph) as f32 * scale).round() as i32
            )
        })
        .collect::<Vec<_>>()
        .join(" ");
    let cid_id = add(&mut objects, format!(
        "<< /Type /Font /Subtype /CIDFontType2 /BaseFont /LLCLIP+LifeLauncherClips /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor {descriptor_id} 0 R /DW 1000 /W [{widths}] /CIDToGIDMap /Identity >>"
    ).into_bytes());
    let mut cmap = String::from("/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n");
    let pairs: Vec<(&u16, &char)> = writer.to_unicode.iter().collect();
    for chunk in pairs.chunks(100) {
        cmap.push_str(&format!("{} beginbfchar\n", chunk.len()));
        for (glyph, character) in chunk {
            cmap.push_str(&format!("<{glyph:04X}> <{}>\n", utf16_hex(**character)));
        }
        cmap.push_str("endbfchar\n");
    }
    cmap.push_str("endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n");
    let to_unicode_id = add(&mut objects, stream("", cmap.as_bytes()));
    let font_id = add(&mut objects, format!(
        "<< /Type /Font /Subtype /Type0 /BaseFont /LLCLIP+LifeLauncherClips /Encoding /Identity-H /DescendantFonts [{cid_id} 0 R] /ToUnicode {to_unicode_id} 0 R >>"
    ).into_bytes());
    let image_ids: Vec<usize> = std::mem::take(&mut writer.images)
        .into_iter()
        .map(|image| add(&mut objects, stream(&image.dictionary, &image.data)))
        .collect();
    let pages_id = objects.len() + 1 + 2 * writer.pages.len();
    let mut kids = Vec::new();
    for page in &writer.pages {
        let content_id = add(&mut objects, stream("", page.content.as_bytes()));
        let images: String = page
            .images
            .iter()
            .map(|index| format!("/Im{index} {} 0 R", image_ids[*index]))
            .collect::<Vec<_>>()
            .join(" ");
        let page_id = add(&mut objects, format!(
            "<< /Type /Page /Parent {pages_id} 0 R /MediaBox [0 0 {PAGE_WIDTH} {PAGE_HEIGHT}] /Resources << /Font << /F1 {font_id} 0 R >> /XObject << {images} >> >> /Contents {content_id} 0 R >>"
        ).into_bytes());
        kids.push(format!("{page_id} 0 R"));
    }
    let pages = add(
        &mut objects,
        format!(
            "<< /Type /Pages /Kids [{}] /Count {} >>",
            kids.join(" "),
            kids.len()
        )
        .into_bytes(),
    );
    debug_assert_eq!(pages, pages_id);
    let catalog = add(
        &mut objects,
        format!("<< /Type /Catalog /Pages {pages} 0 R >>").into_bytes(),
    );

    let mut out: Vec<u8> = b"%PDF-1.7\n%\xE2\xE3\xCF\xD3\n".to_vec();
    let mut offsets = Vec::with_capacity(objects.len());
    for (index, object) in objects.iter().enumerate() {
        offsets.push(out.len());
        out.extend_from_slice(format!("{} 0 obj\n", index + 1).as_bytes());
        out.extend_from_slice(object);
        out.extend_from_slice(b"\nendobj\n");
    }
    let xref = out.len();
    out.extend_from_slice(
        format!("xref\n0 {}\n0000000000 65535 f \n", objects.len() + 1).as_bytes(),
    );
    for offset in offsets {
        out.extend_from_slice(format!("{offset:010} 00000 n \n").as_bytes());
    }
    out.extend_from_slice(
        format!(
            "trailer\n<< /Size {} /Root {catalog} 0 R >>\nstartxref\n{xref}\n%%EOF\n",
            objects.len() + 1
        )
        .as_bytes(),
    );
    out
}

/// Splits clips into groups whose saved pictures stay under `PDF_IMAGE_BYTES_MAX` together.
fn group_for_pdfs<'a>(items: &[&'a ClipItem], dir: Option<&Path>) -> Vec<Vec<&'a ClipItem>> {
    let mut groups: Vec<Vec<&ClipItem>> = vec![Vec::new()];
    let mut bytes = 0u64;
    for item in items {
        let actual = dir
            .map(|dir| {
                item.media_files()
                    .iter()
                    .filter_map(|file| super::plain_media_file(dir, file))
                    .map(|m| m.len())
                    .fold(0u64, u64::saturating_add)
            })
            .unwrap_or_default();
        let size = item.media_bytes().max(actual);
        if bytes.saturating_add(size) > PDF_IMAGE_BYTES_MAX
            && !groups.last().is_none_or(Vec::is_empty)
        {
            groups.push(Vec::new());
            bytes = 0;
        }
        bytes = bytes.saturating_add(size);
        groups.last_mut().expect("there is a group").push(item);
    }
    groups
}

// ---------------------------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------------------------

/// What 「AI に渡す形でコピー」 made: the PDFs, and whether they are on the clipboard.
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipPdfResponse {
    pub files: Vec<String>,
    /// v1.8.0 G2: the videos handed over with the PDFs (only when asked), and their size.
    pub videos: Vec<String>,
    pub video_bytes: u64,
    pub on_clipboard: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
}

const PDF_FOLDER: &str = "clips-pdf";
/// PDFs older than this are removed the next time one is made.
const PDF_KEEP_SECONDS: u64 = 24 * 60 * 60;

/// The folder the PDFs go to: `%TEMP%\Life Launcher\clips-pdf`.
pub(super) fn pdf_root() -> PathBuf {
    std::env::temp_dir().join("Life Launcher").join(PDF_FOLDER)
}

/// Removes the folders of earlier copies that are older than a day.
fn remove_old_pdfs(root: &Path) {
    let Ok(entries) = fs::read_dir(root) else {
        return;
    };
    for entry in entries.flatten() {
        let old = entry
            .metadata()
            .and_then(|metadata| metadata.modified())
            .ok()
            .and_then(|modified| modified.elapsed().ok())
            .is_some_and(|age| age.as_secs() > PDF_KEEP_SECONDS);
        if old && entry.file_type().is_ok_and(|kind| kind.is_dir()) {
            let _ = fs::remove_dir_all(entry.path());
        }
    }
}

/// A part of a file name: no characters Windows refuses, at most 40 characters.
fn file_name_part(value: &str) -> String {
    let cleaned: String = value
        .chars()
        .map(|character| {
            if character.is_control() || "\\/:*?\"<>|".contains(character) {
                ' '
            } else {
                character
            }
        })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    let short: String = cleaned.chars().take(40).collect();
    short.trim_end_matches(['.', ' ']).to_string()
}

fn clip_title(item: &ClipItem) -> String {
    if let Some(post) = &item.post {
        return format!("{} のポスト", post.author.name);
    }
    if let Some(article) = &item.article {
        return article.title.clone();
    }
    "リンク".to_string()
}

/// v1.8.0 G2: what one 「AI に渡す形でコピー」 wrote: the PDFs, and the saved videos handed over
/// with them (when asked).
#[derive(Debug, Default)]
pub(super) struct WrittenClips {
    pub pdfs: Vec<PathBuf>,
    pub videos: Vec<PathBuf>,
    pub video_bytes: u64,
}

/// v1.8.0 G2: the saved videos and GIFs of the clips (and of the posts they quote), in order:
/// each one's file in `media`.
fn saved_videos<'a>(items: &[&'a ClipItem]) -> Vec<&'a ClipMedia> {
    fn visit<'a>(post: &'a ClipPost, out: &mut Vec<&'a ClipMedia>) {
        let body = post
            .x_article
            .iter()
            .flat_map(|article| article.body.iter())
            .filter_map(|block| block.image.as_ref());
        // v1.8.1 X4: an X article's videos too, after the post's own (the order of the PDF).
        for media in post.media.iter().chain(body) {
            if media.kind != ClipMediaKind::Photo && media.file.is_some() {
                out.push(media);
            }
        }
        if let Some(quoted) = &post.quoted {
            visit(quoted, out);
        }
    }
    let mut out = Vec::new();
    for item in items {
        if let Some(post) = &item.post {
            visit(post, &mut out);
        }
    }
    out
}

/// v1.8.0 G2: a saved video next to the PDF, under the name the PDF gives it. A hard link when
/// the two places are on one drive (no copy of a large file), else a copy. The video in the
/// collection is never moved or changed.
fn hand_over_video(from: &Path, to: &Path) -> Result<u64, String> {
    if fs::hard_link(from, to).is_err() {
        fs::copy(from, to).map_err(|error| format!("failed to hand over a video: {error}"))?;
    }
    fs::metadata(to)
        .map(|metadata| metadata.len())
        .map_err(|error| format!("failed to hand over a video: {error}"))
}

/// Writes the PDFs of the clips `ids` (in that order) into a new folder under `root`, and with
/// `with_videos` puts their saved videos next to them (v1.8.0 G2).
pub(super) fn write_clip_pdfs(
    collection: &Path,
    ids: &[String],
    roots: &[String],
    font: &TrueTypeFont,
    root: &Path,
    with_videos: bool,
) -> Result<WrittenClips, String> {
    let loaded = super::load_clip_collection(collection, roots)?;
    // In the order asked for (the order the viewer shows), each clip once.
    let by_id: BTreeMap<&str, &ClipItem> = loaded
        .file
        .items
        .iter()
        .map(|item| (item.id.as_str(), item))
        .collect();
    let mut seen = BTreeSet::new();
    let items: Vec<&ClipItem> = ids
        .iter()
        .filter(|id| seen.insert(id.as_str()))
        .filter_map(|id| by_id.get(id.as_str()).copied())
        .collect();
    if items.is_empty() {
        return Err("the clips are no longer in the collection".to_string());
    }
    let name = super::file_name_text(&loaded.dir)?;
    let collection_name = name
        .strip_suffix(".clips")
        .or_else(|| name.strip_suffix(".CLIPS"))
        .unwrap_or(&name)
        .to_string();
    let media_dir = loaded.dir.join(super::CLIPS_MEDIA_DIR);
    fs::create_dir_all(root).map_err(|error| format!("failed to make the PDF folder: {error}"))?;
    remove_old_pdfs(root);
    let folder = root.join(super::import::unique_stamp());
    fs::create_dir_all(&folder)
        .map_err(|error| format!("failed to make the PDF folder: {error}"))?;
    let base = if items.len() == 1 {
        format!(
            "{} - {}",
            file_name_part(&collection_name),
            file_name_part(&clip_title(items[0]))
        )
    } else {
        format!("{} - {}件", file_name_part(&collection_name), items.len())
    };
    let mut written = WrittenClips::default();
    // v1.8.0 G2: the videos first, so each PDF can name the file its video is handed over by.
    let mut handed_videos = BTreeMap::new();
    if with_videos {
        for (index, media) in saved_videos(&items).into_iter().enumerate() {
            let Some(file) = media.file.as_deref() else {
                continue;
            };
            if handed_videos.contains_key(file)
                || super::plain_media_file(&media_dir, file).is_none()
            {
                continue;
            }
            let extension = Path::new(file)
                .extension()
                .and_then(|extension| extension.to_str())
                .filter(|extension| extension.chars().all(|c| c.is_ascii_alphanumeric()))
                .unwrap_or("mp4");
            let label = if media.kind == ClipMediaKind::Gif {
                "GIF"
            } else {
                "動画"
            };
            let name = format!("{base} - {label} {}.{extension}", index + 1);
            let to = folder.join(&name);
            // A video that is no longer there is left out (the PDF then names no file for it).
            if let Ok(bytes) = hand_over_video(&media_dir.join(file), &to) {
                written.video_bytes += bytes;
                written.videos.push(to);
                handed_videos.insert(file.to_string(), name);
            }
        }
    }
    let groups = group_for_pdfs(&items, Some(&media_dir));
    for (index, group) in groups.iter().enumerate() {
        let file_name = if groups.len() == 1 {
            format!("{base}.pdf")
        } else {
            format!("{base} - {}.pdf", index + 1)
        };
        let subtitle = if groups.len() == 1 {
            format!(
                "{} 件のクリップ · Life Launcher のクリップ集から",
                group.len()
            )
        } else {
            format!(
                "{} 件のクリップ({} / {})· Life Launcher のクリップ集から",
                group.len(),
                index + 1,
                groups.len()
            )
        };
        let pdf = render_pdf(
            font,
            &collection_name,
            &subtitle,
            group,
            &media_dir,
            &handed_videos,
        );
        let path = folder.join(file_name);
        fs::write(&path, pdf).map_err(|error| format!("failed to write the PDF: {error}"))?;
        written.pdfs.push(path);
    }
    Ok(written)
}

/// 「AI に渡す形でコピー」: the clips as PDFs, put on the clipboard as files. v1.8.0 G2: with
/// `with_videos`, their saved videos go on the clipboard too, after the PDFs.
#[tauri::command]
pub async fn copy_clips_for_ai(
    path: String,
    ids: Vec<String>,
    with_videos: Option<bool>,
) -> Result<ClipPdfResponse, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let roots = super::read_configured_root_strings()?;
        let font = system_font()?;
        let written = write_clip_pdfs(
            Path::new(&path),
            &ids,
            &roots,
            &font,
            &pdf_root(),
            with_videos.unwrap_or(false),
        )?;
        let all: Vec<PathBuf> = written
            .pdfs
            .iter()
            .chain(written.videos.iter())
            .cloned()
            .collect();
        let (on_clipboard, message) = match put_files_on_clipboard(&all) {
            Ok(()) => (true, None),
            Err(error) => (false, Some(error)),
        };
        Ok(ClipPdfResponse {
            files: written
                .pdfs
                .iter()
                .map(|file| super::path_for_response(file))
                .collect(),
            videos: written
                .videos
                .iter()
                .map(|file| super::path_for_response(file))
                .collect(),
            video_bytes: written.video_bytes,
            on_clipboard,
            message,
        })
    })
    .await
    .map_err(|error| format!("failed to make the PDF: {error}"))?
}

/// The PDF's folder in Explorer, with the PDF selected. Only PDFs this feature made.
#[tauri::command]
pub fn reveal_clip_pdf(path: String) -> Result<(), String> {
    let file = checked_pdf_path(Path::new(&path), &pdf_root())?;
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // Explorer reads its own command line: `/select,"C:\…\a b.pdf"` (a path has no `"`), and
        // does not take the `\\?\` form that canonicalize gives.
        std::process::Command::new(crate::system_exe::explorer())
            .raw_arg(format!("/select,\"{}\"", super::path_for_response(&file)))
            .spawn()
            .map_err(|error| format!("failed to open the PDF folder: {error}"))?;
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = file;
        Err("showing the PDF is unsupported on this platform".to_string())
    }
}

/// `path` is a PDF inside `root` (after following links).
pub(super) fn checked_pdf_path(path: &Path, root: &Path) -> Result<PathBuf, String> {
    let refused = || "only the PDFs of 「AI に渡す形でコピー」 can be shown".to_string();
    let file = fs::canonicalize(path).map_err(|_| refused())?;
    let root = fs::canonicalize(root).map_err(|_| refused())?;
    let is_pdf = file
        .extension()
        .is_some_and(|extension| extension.eq_ignore_ascii_case("pdf"));
    if !is_pdf || !file.starts_with(&root) || !file.is_file() {
        return Err(refused());
    }
    Ok(file)
}

/// v1.8.0 G3: the folder of one copy for an AI: the folder right under `root` that holds the PDF.
pub(super) fn checked_copy_folder(path: &Path, root: &Path) -> Result<PathBuf, String> {
    let file = checked_pdf_path(path, root)?;
    let root = fs::canonicalize(root).map_err(|error| error.to_string())?;
    let folder = file
        .parent()
        .filter(|folder| folder.parent() == Some(root.as_path()))
        .ok_or_else(|| "only the copies of 「AI に渡す形でコピー」 can be removed".to_string())?;
    Ok(folder.to_path_buf())
}

/// v1.8.0 G3: whether the PDF of a copy for an AI is still there (a clip's menu asks).
#[tauri::command]
pub fn clip_ai_copy_exists(path: String) -> bool {
    checked_pdf_path(Path::new(&path), &pdf_root()).is_ok()
}

/// v1.8.0 G3: removes one copy for an AI: its folder in the app's PDF folder (the PDFs and the
/// videos handed over; a video there is a hard link or a copy, so the clip's own video stays).
#[tauri::command]
pub fn remove_clip_ai_copy(path: String) -> Result<(), String> {
    let folder = checked_copy_folder(Path::new(&path), &pdf_root())?;
    fs::remove_dir_all(&folder).map_err(|error| format!("failed to remove the copy: {error}"))
}

/// The files as a file drop on the clipboard (what Explorer's 「コピー」 puts there).
#[cfg(windows)]
fn put_files_on_clipboard(files: &[PathBuf]) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows::Win32::Foundation::{GlobalFree, HANDLE, POINT};
    use windows::Win32::System::DataExchange::{
        CloseClipboard, EmptyClipboard, OpenClipboard, SetClipboardData,
    };
    use windows::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GHND};
    use windows::Win32::System::Ole::CF_HDROP;
    use windows::Win32::UI::Shell::DROPFILES;

    // DROPFILES, then each path in UTF-16 ending in 0, then one more 0.
    let mut names: Vec<u16> = Vec::new();
    for file in files {
        names.extend(file.as_os_str().encode_wide());
        names.push(0);
    }
    names.push(0);
    let header = std::mem::size_of::<DROPFILES>();
    let size = header + names.len() * 2;
    let failed = |what: &str| format!("could not put the PDF on the clipboard ({what})");
    unsafe {
        let memory = GlobalAlloc(GHND, size).map_err(|_| failed("memory"))?;
        let pointer = GlobalLock(memory) as *mut u8;
        if pointer.is_null() {
            let _ = GlobalFree(Some(memory));
            return Err(failed("memory"));
        }
        let drop = DROPFILES {
            pFiles: header as u32,
            pt: POINT { x: 0, y: 0 },
            fNC: false.into(),
            fWide: true.into(),
        };
        std::ptr::write_unaligned(pointer as *mut DROPFILES, drop);
        std::ptr::copy_nonoverlapping(
            names.as_ptr() as *const u8,
            pointer.add(header),
            names.len() * 2,
        );
        let _ = GlobalUnlock(memory);
        // Another app may hold the clipboard for a moment.
        let mut opened = false;
        for _ in 0..10 {
            if OpenClipboard(None).is_ok() {
                opened = true;
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(30));
        }
        if !opened {
            let _ = GlobalFree(Some(memory));
            return Err(failed("another app is using the clipboard"));
        }
        let result = EmptyClipboard()
            .and_then(|()| SetClipboardData(CF_HDROP.0 as u32, Some(HANDLE(memory.0))));
        let _ = CloseClipboard();
        if result.is_err() {
            // The clipboard did not take the memory, so it is still ours.
            let _ = GlobalFree(Some(memory));
            return Err(failed("the clipboard refused it"));
        }
    }
    Ok(())
}

#[cfg(not(windows))]
fn put_files_on_clipboard(_files: &[PathBuf]) -> Result<(), String> {
    Err("putting files on the clipboard is unsupported on this platform".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_item(id: &str, bytes: u64) -> ClipItem {
        serde_json::from_str(&format!(
            r#"{{"id":"{id}","kind":"post","url":"https://x.com/a/status/1","savedAt":"2026-12-10T00:00:00Z",
            "post":{{"id":"1","createdAt":"2026-12-09T13:31:33Z","author":{{"name":"山田","screenName":"yamada"}},
            "segments":[{{"kind":"text","text":"日本語の文。English text."}}],
            "media":[{{"kind":"photo","file":"missing.jpg","bytes":{bytes},"remoteUrl":"x"}}]}}}}"#
        ))
        .expect("item")
    }

    /// v1.8.0 G2: a post with a saved video, an unsaved one, a photo and a quote with a GIF.
    fn video_item(id: &str, post_id: &str, reply_to: Option<&str>) -> ClipItem {
        let reply = reply_to
            .map(|parent| format!(r#","replyTo":{{"id":"{parent}","screenName":"a"}}"#))
            .unwrap_or_default();
        serde_json::from_str(&format!(
            r#"{{"id":"{id}","kind":"post","url":"https://x.com/a/status/{post_id}","savedAt":"2026-12-10T00:00:00Z",
            "post":{{"id":"{post_id}","createdAt":"2026-12-09T13:31:33Z","author":{{"name":"a","screenName":"a"}}{reply},
            "segments":[],"media":[
              {{"kind":"photo","file":"{id}-p.jpg","bytes":1,"remoteUrl":"x"}},
              {{"kind":"video","file":"{id}-1.mp4","poster":"{id}-1p.png","bytes":5,"remoteUrl":"x","durationMs":42400}},
              {{"kind":"video","bytes":0,"remoteUrl":"https://video.example/v.mp4"}}],
            "quoted":{{"id":"9","createdAt":"2026-12-09T13:31:33Z","author":{{"name":"b","screenName":"b"}},"segments":[],
              "media":[{{"kind":"gif","file":"{id}-q.mp4","bytes":3,"remoteUrl":"x"}}]}}}}}}"#
        ))
        .expect("item")
    }

    #[test]
    fn the_saved_videos_of_clips_and_their_quotes_are_found_in_order() {
        let first = video_item("x-1", "1", None);
        let reply = video_item("x-2", "2", Some("1"));
        let found: Vec<&str> = saved_videos(&[&first, &reply])
            .into_iter()
            .filter_map(|media| media.file.as_deref())
            .collect();
        assert_eq!(found, ["x-1-1.mp4", "x-1-q.mp4", "x-2-1.mp4", "x-2-q.mp4"]);
        // v1.8.1 X4: an X article's saved videos come after the post's own, before its quote's.
        let mut article = video_item("x-3", "3", None);
        let post = article.post.as_mut().expect("a post");
        let mut body_video = post.media[1].clone();
        body_video.file = Some("x-3-a.mp4".to_string());
        let mut unsaved = body_video.clone();
        unsaved.file = None;
        use super::super::model::{ClipXArticle, ClipXArticleBlock};
        let block = |media: ClipMedia| ClipXArticleBlock {
            kind: "video".to_string(),
            text: String::new(),
            image: Some(media),
        };
        post.x_article = Some(ClipXArticle {
            url: "https://x.com/i/article/3".to_string(),
            title: "t".to_string(),
            preview: String::new(),
            cover: None,
            body: vec![block(body_video), block(unsaved)],
            body_saved_at: None,
            translation: None,
        });
        let found: Vec<&str> = saved_videos(&[&article])
            .into_iter()
            .filter_map(|media| media.file.as_deref())
            .collect();
        assert_eq!(found, ["x-3-1.mp4", "x-3-a.mp4", "x-3-q.mp4"]);
        assert_eq!(video_length(42_400), "0:42");
        assert_eq!(video_length(62_000), "1:02");
        assert_eq!(video_length(3_723_000), "1:02:03");
    }

    #[test]
    fn a_video_is_handed_over_without_touching_the_saved_one() {
        let root =
            std::env::temp_dir().join(format!("life-launcher-hand-over-{}", std::process::id()));
        fs::create_dir_all(&root).unwrap();
        let saved = root.join("x-1-1.mp4");
        fs::write(&saved, b"video bytes").unwrap();
        let handed = root.join("Reading - 動画 1.mp4");
        assert_eq!(hand_over_video(&saved, &handed).unwrap(), 11);
        assert_eq!(fs::read(&handed).unwrap(), b"video bytes");
        fs::remove_file(&handed).unwrap();
        assert_eq!(
            fs::read(&saved).unwrap(),
            b"video bytes",
            "the saved video stays"
        );
        assert!(hand_over_video(&root.join("missing.mp4"), &handed).is_err());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn clips_are_split_when_their_pictures_pass_the_limit() {
        let big = sample_item("a", PDF_IMAGE_BYTES_MAX - 10);
        let small = sample_item("b", 20);
        let one = sample_item("c", 5);
        let groups = group_for_pdfs(&[&big, &small, &one], None);
        assert_eq!(groups.len(), 2);
        assert_eq!(groups[0].len(), 1);
        assert_eq!(groups[1].len(), 2);
        let huge = sample_item("d", PDF_IMAGE_BYTES_MAX * 2);
        assert_eq!(
            group_for_pdfs(&[&huge], None).len(),
            1,
            "one clip is never split"
        );
    }

    #[test]
    fn file_names_have_no_characters_windows_refuses() {
        assert_eq!(file_name_part("a/b:c*?\"<>|d"), "a b c d");
        assert_eq!(file_name_part("ends with dots..."), "ends with dots");
        assert_eq!(file_name_part(&"長".repeat(60)).chars().count(), 40);
        assert_eq!(display_time("2026-12-09T13:31:33Z"), "2026-12-09 13:31 UTC");
        assert!(is_closing('。') && is_closing('」') && !is_closing('あ'));
    }

    /// v1.8.0 G3: only the folder of one copy (right under the PDF folder) can be removed.
    #[test]
    fn only_the_folder_of_one_copy_can_be_removed() {
        let root =
            std::env::temp_dir().join(format!("life-launcher-pdf-remove-{}", std::process::id()));
        fs::create_dir_all(root.join("1").join("2")).unwrap();
        fs::write(root.join("1").join("a.pdf"), b"%PDF").unwrap();
        fs::write(root.join("1").join("2").join("b.pdf"), b"%PDF").unwrap();
        fs::write(root.join("c.pdf"), b"%PDF").unwrap();
        let folder = checked_copy_folder(&root.join("1").join("a.pdf"), &root).unwrap();
        assert_eq!(folder, fs::canonicalize(root.join("1")).unwrap());
        assert!(checked_copy_folder(&root.join("1").join("2").join("b.pdf"), &root).is_err());
        assert!(
            checked_copy_folder(&root.join("c.pdf"), &root).is_err(),
            "not the PDF folder itself"
        );
        assert!(checked_copy_folder(&root.join("1").join("missing.pdf"), &root).is_err());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn only_pdfs_in_the_pdf_folder_are_shown() {
        let root =
            std::env::temp_dir().join(format!("life-launcher-pdf-check-{}", std::process::id()));
        let outside = root.with_extension("outside");
        fs::create_dir_all(root.join("1")).unwrap();
        fs::create_dir_all(&outside).unwrap();
        fs::write(root.join("1").join("a.pdf"), b"%PDF").unwrap();
        fs::write(root.join("1").join("a.txt"), b"text").unwrap();
        fs::write(outside.join("b.pdf"), b"%PDF").unwrap();
        assert!(checked_pdf_path(&root.join("1").join("a.pdf"), &root).is_ok());
        assert!(checked_pdf_path(&root.join("1").join("a.txt"), &root).is_err());
        assert!(checked_pdf_path(&outside.join("b.pdf"), &root).is_err());
        assert!(
            checked_pdf_path(&root.join("1").join("..").join("..").join("x.pdf"), &root).is_err()
        );
        let _ = fs::remove_dir_all(&root);
        let _ = fs::remove_dir_all(&outside);
    }

    /// The real font of this computer: the PDF holds the text, can be searched and names its font.
    #[cfg(windows)]
    #[test]
    fn writes_a_pdf_with_the_japanese_system_font() {
        // A build server may have no Japanese font; on a PC it must be found.
        let font = match system_font() {
            Ok(font) => font,
            Err(_) if std::env::var_os("CI").is_some() => return,
            Err(error) => panic!("a Japanese system font: {error}"),
        };
        let item = sample_item("x-1", 0);
        let pdf = render_pdf(
            &font,
            "読むもの",
            "1 件",
            &[&item],
            Path::new("missing-media"),
            &BTreeMap::new(),
        );
        assert!(pdf.starts_with(b"%PDF-1.7"));
        assert!(pdf.ends_with(b"%%EOF\n"));
        let text = String::from_utf8_lossy(&pdf);
        assert!(text.contains("/FontFile2") && text.contains("/ToUnicode"));
        // 日 is U+65E5: the map from glyphs back to text has it.
        assert!(text.contains("<65E5>"));
        let subset = font.subset(&[font.glyph('日')].into_iter().collect());
        assert!(
            subset.len() < font.data.len() / 2,
            "only the used glyphs are kept"
        );
    }

    #[test]
    fn png_without_transparency_is_kept_with_its_predictors() {
        // A 1x1 RGB PNG.
        let png: Vec<u8> = [
            &b"\x89PNG\r\n\x1a\n"[..],
            &[0, 0, 0, 13],
            b"IHDR",
            &[0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0],
            &[0x90, 0x77, 0x53, 0xDE],
            &[0, 0, 0, 12],
            b"IDAT",
            &[
                0x08, 0xD7, 0x63, 0xF8, 0xCF, 0xC0, 0x00, 0x00, 0x03, 0x01, 0x01, 0x00,
            ],
            &[0x18, 0xDD, 0x8D, 0xB0],
            &[0, 0, 0, 0],
            b"IEND",
            &[0xAE, 0x42, 0x60, 0x82],
        ]
        .concat();
        let image = png_image(&png).expect("png");
        assert_eq!((image.width, image.height), (1, 1));
        assert!(image.dictionary.contains("/Predictor 15 /Colors 3"));
        assert_eq!(image.data.len(), 12);
        let mut rgba = png.clone();
        rgba[25] = 6;
        assert!(png_image(&rgba).is_none(), "transparency is not kept");
    }

    #[test]
    fn a_palette_png_needs_whole_colours_in_its_palette() {
        // v1.8.0 E1 (M-5): a palette of 1 or 2 bytes made `len / 3 - 1` go below zero.
        let png = |palette: &[u8]| -> Vec<u8> {
            [
                &b"\x89PNG\r\n\x1a\n"[..],
                &[0, 0, 0, 13],
                b"IHDR",
                &[0, 0, 0, 1, 0, 0, 0, 1, 8, 3, 0, 0, 0],
                &[0, 0, 0, 0],
                &(palette.len() as u32).to_be_bytes(),
                b"PLTE",
                palette,
                &[0, 0, 0, 0],
                &[0, 0, 0, 2],
                b"IDAT",
                &[0x08, 0xD7],
                &[0, 0, 0, 0],
                &[0, 0, 0, 0],
                b"IEND",
                &[0, 0, 0, 0],
            ]
            .concat()
        };
        assert!(png_image(&png(&[1])).is_none());
        assert!(png_image(&png(&[1, 2])).is_none());
        assert!(png_image(&png(&[1, 2, 3, 4])).is_none());
        let image = png_image(&png(&[0xFF, 0, 0])).expect("one colour");
        assert!(image
            .dictionary
            .contains("[/Indexed /DeviceRGB 0 <FF0000>]"));
    }

    #[test]
    fn a_time_with_other_letters_is_left_as_it_is() {
        // v1.8.0 E1 (H-3): this cut a character in two and stopped the program.
        assert_eq!(display_time("2026-12-09T12:3あ"), "2026-12-09T12:3あ");
        assert_eq!(display_time("2026-12-09T13:31:33Z"), "2026-12-09 13:31 UTC");
    }

    #[test]
    fn jpeg_size_comes_from_its_frame_header() {
        let jpeg: Vec<u8> = [
            &[0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x04, 0x00, 0x00][..],
            &[0xFF, 0xC0, 0x00, 0x11, 0x08, 0x00, 0x20, 0x00, 0x40, 0x03],
            &[0u8; 12],
        ]
        .concat();
        let image = jpeg_image(jpeg).expect("jpeg");
        assert_eq!((image.width, image.height), (64, 32));
        assert!(image.dictionary.contains("/DCTDecode") && image.dictionary.contains("/DeviceRGB"));
        assert!(jpeg_image(vec![0, 1, 2]).is_none());
    }

    #[test]
    fn utf16_for_the_to_unicode_map() {
        assert_eq!(utf16_hex('あ'), "3042");
        assert_eq!(utf16_hex('😀'), "D83DDE00");
    }
}
