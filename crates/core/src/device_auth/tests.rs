//! Tests for the device-auth token scheme. Kept in a `tests.rs` file so CodeQL's
//! paths-ignore (see .github/codeql/codeql-config.yml) covers the throwaway test
//! passwords/vectors here; the algorithm in ../device_auth.rs stays scanned.
use super::*;

#[test]
fn both_substitution_boxes_are_permutations() {
    for (name, t) in [("keys1", &KEYS1), ("keys2", &KEYS2)] {
        let mut seen = [false; 256];
        for &b in t.iter() {
            seen[b as usize] = true;
        }
        assert!(
            seen.iter().all(|&s| s),
            "{name} is not a permutation of 0..=255"
        );
    }
}

#[test]
fn output_is_sixteen_upper_hex() {
    let h = device_hash("anything");
    assert_eq!(h.len(), 16);
    assert!(h
        .bytes()
        .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_lowercase()));
}

/// Regression vectors from our own verified implementation (not external truth, but they pin the
/// algorithm so a later edit that changes the output is caught).
#[test]
fn device_hash_regression_vectors() {
    assert_eq!(device_hash(""), "B005D790879EB63F");
    assert_eq!(device_hash("stomptest1"), "F65F9C5713231CE8");
}

/// Ground truth: tokens a REAL pedal (firmware 2.5.3) accepted to unlock, captured 2026-12-22 with
/// the throwaway password `stomptest2` (challenge -> token the pedal answered `y` to). Each is an
/// independent random challenge, so matching all of them pins the algorithm to the hardware's.
#[test]
fn lock_token_matches_real_pedal_unlock_tokens() {
    const VECTORS: &[(&str, &str, &str)] = &[
        ("stomptest2", "179F6AF0BE68C29A", "1002D567584FCF3B"),
        ("stomptest2", "322EA2B726F9021F", "205C33DC64146C74"),
        ("stomptest2", "3815D9A748F692F9", "25868A5BAEEB7422"),
        ("stomptest2", "39F92B44BEB7AF14", "EC279D1468E647D0"),
    ];
    for (pw, challenge, expected) in VECTORS {
        assert_eq!(
            &lock_token(pw, challenge),
            expected,
            "challenge {challenge}"
        );
    }
}

#[test]
fn a_wrong_password_does_not_produce_the_token() {
    // Same challenge as a known vector, wrong password -> must not collide.
    assert_ne!(
        lock_token("stomptest1", "179F6AF0BE68C29A"),
        "1002D567584FCF3B"
    );
}
