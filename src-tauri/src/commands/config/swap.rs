use super::{current_source_snapshot, AppConfig, TODAY_ITEM_LIMIT};
use crate::models::TodayItem;
use std::collections::BTreeMap;

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SwapRequest {
    pub slot: usize,
    pub before: TodayItem,
    pub operation_id: String,
    pub undo: bool,
    pub previous_tokens: BTreeMap<String, String>,
}

const CONFLICT: &str = "今日の3件または元の一手が変わりました。もう一度選んでください";

fn canonical(config: &AppConfig, key: &str) -> String {
    if !key.starts_with("wishlist:") || current_source_snapshot(config, key).is_some() {
        return key.to_owned();
    }
    let mut matches = config.inbox.iter().filter(|item| {
        key == format!(
            "wishlist:{}:{}",
            item.project_id.as_deref().unwrap_or("none"),
            item.text.trim()
        )
    });
    if let Some(id) = matches.next().and_then(|item| item.id.as_ref()) {
        if matches.next().is_none() {
            return format!("wishlist:{id}");
        }
    }
    key.to_owned()
}

fn key(config: &AppConfig, item: &TodayItem, index: usize) -> String {
    item.source_key
        .as_deref()
        .map(|s| canonical(config, s))
        .unwrap_or_else(|| {
            format!(
                "legacy:{index}:{}:{}",
                item.project_id.as_deref().unwrap_or(""),
                item.text
            )
        })
}

// Called under the config write lock. Apply only the requested slot and its tokens
// to the live file, even when a different window changed unrelated fields.
pub(super) fn apply(
    mut disk: AppConfig,
    proposed: &AppConfig,
    request: &SwapRequest,
) -> Result<AppConfig, String> {
    let slot = request.slot;
    let old = disk.today.items.get(slot).ok_or(CONFLICT)?;
    let replacement = proposed.today.items.get(slot).ok_or(CONFLICT)?;
    let id = &request.operation_id;
    if disk.today.date != proposed.today.date
        || !id.starts_with("swap:")
        || (!request.undo && disk.today.items.len() != TODAY_ITEM_LIMIT)
        || old != &request.before
        || old.done
        || replacement.done
        || replacement.text.trim().is_empty()
    {
        return Err(CONFLICT.into());
    }
    let leaving = key(&disk, old, slot);
    let entering = key(&disk, replacement, slot);
    let pair = [leaving.as_str(), entering.as_str()];
    if leaving == entering
        || disk
            .today
            .items
            .iter()
            .enumerate()
            .any(|(index, row)| index != slot && pair.contains(&key(&disk, row, index).as_str()))
    {
        return Err(CONFLICT.into());
    }
    for source in pair {
        let token = disk.today.selection_mutation_tokens.get(source);
        if token != request.previous_tokens.get(source)
            || (request.undo && token != Some(id))
            || (!request.undo && token == Some(id))
            || current_source_snapshot(&disk, source) != current_source_snapshot(proposed, source)
        {
            return Err(CONFLICT.into());
        }
    }
    // v2.0.1 R1 (敵対的レビュー M-04): the row that comes back by 元に戻す is checked against its
    // source too (the screen already drops the undo when the source changes; this is the second
    // check, in the file). A row from before today items had a source key has nothing to check.
    let checkable = entering.starts_with("project:") || entering.starts_with("wishlist:");
    if !request.undo || checkable {
        let valid = if let Some(project_id) = entering.strip_prefix("project:") {
            disk.projects
                .iter()
                .find(|p| p.id == project_id)
                .and_then(|p| p.next_step.as_ref())
                .is_some_and(|step| {
                    step.generation_id == replacement.source_generation_id
                        && step.text.trim() == replacement.text
                        && replacement.project_id.as_deref() == Some(project_id)
                })
        } else {
            disk.inbox.iter().any(|item| {
                item.id
                    .as_deref()
                    .is_some_and(|id| entering == format!("wishlist:{id}"))
                    && item.text.trim() == replacement.text
                    && item.project_id == replacement.project_id
            })
        };
        if !valid {
            return Err(CONFLICT.into());
        }
    }
    let mut tokens = std::mem::take(&mut disk.today.selection_mutation_tokens);
    tokens.retain(|k, _| !pair.contains(&canonical(&disk, k).as_str()));
    if !request.undo {
        for source in pair {
            tokens.insert(source.to_owned(), id.clone());
        }
    }
    disk.today.selection_mutation_tokens = tokens;
    disk.today.items[slot] = replacement.clone();
    Ok(disk)
}
