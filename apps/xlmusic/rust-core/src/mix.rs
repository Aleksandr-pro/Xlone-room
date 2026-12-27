//! Генератор миксов, умный шаффл и логика очереди воспроизведения.
//!
//! Идея: микс не должен повторять исполнителя подряд, не должен тащить
//! только что прослушанное и должен опираться на вкус — лайки, историю,
//! любимых исполнителей.

use crate::model::Track;
use crate::text::similarity;

struct Lcg {
    state: u64,
}

impl Lcg {
    fn new(seed: u64) -> Lcg {
        Lcg {
            state: seed ^ 0x9E37_79B9_7F4A_7C15,
        }
    }

    fn next_u64(&mut self) -> u64 {
        self.state = self
            .state
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        self.state
    }

    fn next_unit(&mut self) -> f64 {
        (self.next_u64() >> 11) as f64 / (1u64 << 53) as f64
    }
}

/// Детерминированный шаффл (Фишер—Йетс): одинаковый seed — одинаковый порядок.
pub fn shuffle_order(len: usize, seed: u64) -> Vec<usize> {
    let mut order: Vec<usize> = (0..len).collect();
    if len < 2 {
        return order;
    }
    let mut rng = Lcg::new(seed);
    for i in (1..len).rev() {
        let j = (rng.next_unit() * (i as f64 + 1.0)) as usize % (i + 1);
        order.swap(i, j);
    }
    order
}

fn is_recent(track: &Track, recent: &[String]) -> bool {
    recent.iter().any(|id| id == &track.id)
}

fn is_liked(track: &Track, liked: &[String]) -> bool {
    liked.iter().any(|id| id == &track.id)
}

/// Умный микс: `seed_id` задаёт «настроение» (радио от трека),
/// без seed собирается персональный микс из лайков и истории.
pub fn smart_mix(
    tracks: &[Track],
    seed_id: Option<&str>,
    count: usize,
    recent: &[String],
    liked: &[String],
    seed: u64,
) -> Vec<String> {
    if tracks.is_empty() {
        return Vec::new();
    }
    let mut rng = Lcg::new(seed);
    let seed_track = seed_id.and_then(|id| tracks.iter().find(|track| track.id == id).cloned());

    let mut scored: Vec<(f64, &Track)> = Vec::new();
    for track in tracks {
        if let Some(seed_track) = &seed_track {
            if track.id == seed_track.id {
                continue;
            }
        }
        let mut score: f64 = 0.0;

        if let Some(seed_track) = &seed_track {
            if !track.artist.is_empty()
                && crate::text::normalize(&track.artist) == crate::text::normalize(&seed_track.artist)
            {
                score += 0.62;
            } else if !track.artist.is_empty() {
                score += 0.18 * similarity(&track.artist, &seed_track.artist);
            }
            if !track.genre.is_empty() && !seed_track.genre.is_empty() {
                if crate::text::normalize(&track.genre) == crate::text::normalize(&seed_track.genre) {
                    score += 0.2;
                }
            }
            score += 0.12 * similarity(&track.title, &seed_track.title);
        } else {
            if is_liked(track, liked) {
                score += 0.4;
            }
            let plays = track.play_count.min(20) as f64;
            score += plays / 40.0;
            if track.play_count > 0 {
                score += 0.1;
            }
        }

        if is_liked(track, liked) {
            score += 0.12;
        }
        if is_recent(track, recent) {
            score -= 0.3;
        }
        if track.preview {
            score -= 0.15;
        }
        // Немного случайности, чтобы микс не был одинаковым каждый день.
        score += rng.next_unit() * 0.22;
        scored.push((score, track));
    }

    scored.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal));

    let mut picked: Vec<String> = Vec::new();
    let mut artist_counts: Vec<(String, usize)> = Vec::new();
    let mut last_artist = String::new();
    let limit = count.max(1);

    // Первый проход: не больше двух треков одного исполнителя и без повторов подряд.
    for (_, track) in scored.iter() {
        if picked.len() >= limit {
            break;
        }
        let artist_key = crate::text::normalize(&track.artist);
        let count_for_artist = artist_counts
            .iter()
            .find(|(name, _)| name == &artist_key)
            .map(|(_, count)| *count)
            .unwrap_or(0);
        if count_for_artist >= 2 {
            continue;
        }
        if artist_key == last_artist && !artist_key.is_empty() {
            continue;
        }
        picked.push(track.id.clone());
        last_artist = artist_key.clone();
        match artist_counts.iter_mut().find(|(name, _)| name == &artist_key) {
            Some(slot) => slot.1 += 1,
            None => artist_counts.push((artist_key, 1)),
        }
    }

    // Второй проход: если библиотека мала — добираем остальными.
    if picked.len() < limit {
        for (_, track) in scored.iter() {
            if picked.len() >= limit {
                break;
            }
            if !picked.contains(&track.id) {
                picked.push(track.id.clone());
            }
        }
    }

    picked
}

/// «Радио от трека» — то же, что микс с seed, но всегда с 1-й позиции самого трека.
pub fn radio_from(track: &Track, tracks: &[Track], count: usize, seed: u64) -> Vec<String> {
    let mut result = vec![track.id.clone()];
    let picked = smart_mix(
        tracks,
        Some(&track.id),
        count.saturating_sub(1),
        &[],
        &[],
        seed,
    );
    result.extend(picked);
    result
}

pub struct QueueStep {
    pub index: i64,
    pub order: Vec<usize>,
}

/// Шаг очереди вперёд/назад с учётом повтора, шаффла и конца списка.
pub fn queue_step(
    len: usize,
    index: i64,
    forward: bool,
    repeat: &str,
    shuffle: bool,
    order: &[usize],
    seed: u64,
) -> QueueStep {
    if len == 0 {
        return QueueStep {
            index: -1,
            order: Vec::new(),
        };
    }
    if repeat == "one" {
        return QueueStep {
            index: if index < 0 { 0 } else { index },
            order: order.to_vec(),
        };
    }

    let mut working_order: Vec<usize> = if shuffle && order.len() == len {
        order.to_vec()
    } else if shuffle {
        shuffle_order(len, seed)
    } else {
        (0..len).collect()
    };

    if working_order.len() != len {
        working_order = (0..len).collect();
    }

    let position = working_order
        .iter()
        .position(|item| *item as i64 == index);

    let next_position = match position {
        Some(pos) => {
            if forward {
                if pos + 1 < working_order.len() {
                    Some(pos + 1)
                } else if repeat == "all" {
                    Some(0)
                } else {
                    None
                }
            } else if pos > 0 {
                Some(pos - 1)
            } else if repeat == "all" && !working_order.is_empty() {
                Some(working_order.len() - 1)
            } else {
                None
            }
        }
        None => {
            if index < 0 {
                Some(0)
            } else if forward {
                Some((index as usize + 1).min(working_order.len() - 1))
            } else {
                Some(0)
            }
        }
    };

    match next_position {
        Some(pos) => QueueStep {
            index: working_order[pos] as i64,
            order: working_order,
        },
        None => QueueStep {
            index: -1,
            order: working_order,
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn track(id: &str, artist: &str, title: &str) -> Track {
        Track {
            id: id.into(),
            artist: artist.into(),
            title: title.into(),
            ..Default::default()
        }
    }

    #[test]
    fn shuffle_is_deterministic() {
        assert_eq!(shuffle_order(10, 42), shuffle_order(10, 42));
        assert_ne!(shuffle_order(10, 42), shuffle_order(10, 43));
        let mut sorted = shuffle_order(10, 42);
        sorted.sort();
        assert_eq!(sorted, (0..10).collect::<Vec<usize>>());
    }

    #[test]
    fn mix_avoids_same_artist_streaks() {
        let tracks = vec![
            track("1", "A", "t1"),
            track("2", "A", "t2"),
            track("3", "A", "t3"),
            track("4", "B", "t4"),
            track("5", "C", "t5"),
            track("6", "D", "t6"),
        ];
        let mix = smart_mix(&tracks, None, 5, &[], &[], 7);
        assert_eq!(mix.len(), 5);
        let a_count = mix.iter().filter(|id| ["1", "2", "3"].contains(&id.as_str())).count();
        assert!(a_count <= 2, "artist overrepresented: {mix:?}");
    }

    #[test]
    fn queue_walks_and_stops() {
        let step = queue_step(3, 0, true, "off", false, &[], 1);
        assert_eq!(step.index, 1);
        let end = queue_step(3, 2, true, "off", false, &[], 1);
        assert_eq!(end.index, -1);
        let wrapped = queue_step(3, 2, true, "all", false, &[], 1);
        assert_eq!(wrapped.index, 0);
        let repeat_one = queue_step(3, 2, true, "one", false, &[], 1);
        assert_eq!(repeat_one.index, 2);
    }
}
