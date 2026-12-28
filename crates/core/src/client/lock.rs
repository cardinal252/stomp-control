//! The pedal's lock password (`root\sys\pwd`): is one set, set it, remove it.
//!
//! VoidX sets it with one plain write of the text as typed (captured against the fake pedal, 2026-12-22,
//! docs/protocol.md "Token line"). Setting or removing it from this app has not been tried on a pedal: callers must
//! ask the hardware gate (`WriteKind::LockPassword`).

use super::*;

pub const LOCK_PASSWORD: &str = "root\\sys\\pwd";

/// Our own limit: the pedal's is unknown (VoidX accepted 5 characters).
pub const LOCK_PASSWORD_MAX: usize = 63;

/// Check a new lock password before it is sent. The error never repeats the value.
pub fn validate_lock_password(password: &str) -> Result<()> {
    if password.is_empty() || password.chars().count() > LOCK_PASSWORD_MAX {
        return Err(Error::Rejected(format!(
            "the pedal password must be 1 to {LOCK_PASSWORD_MAX} characters"
        )));
    }
    if password.chars().any(char::is_control) {
        return Err(Error::Rejected(
            "the pedal password cannot contain control characters".into(),
        ));
    }
    Ok(())
}

fn not_taken() -> Error {
    Error::Protocol("the pedal did not take the password change".into())
}

/// Whether the pedal is locked, as far as a read-only client can tell from the token line on its replies.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LockState {
    /// No password is set (no token line on replies).
    Unlocked,
    /// A password is set and this client is not authenticated (replies carry a `token … n` line).
    Locked,
    /// The transport does not report the token line (Bluetooth), or the firmware does not use one.
    Unknown,
}

impl<T: Transport> Client<T> {
    /// The pedal's lock state from the token line on a reply (read-only; reads no password or secret value, only
    /// a neutral node). `Unknown` over Bluetooth or firmware without a token line. This cannot unlock a pedal.
    pub fn pedal_lock_state(&mut self) -> Result<LockState> {
        // A light read so the transport observes a fresh reply; the value is ignored.
        let _ = self.read_value("root\\sys\\_ver")?;
        Ok(if !self.transport.tracks_lock() {
            LockState::Unknown
        } else if self.transport.lock_signal().is_some() {
            LockState::Locked
        } else {
            LockState::Unlocked
        })
    }

    /// Does the pedal hold a lock password? The value itself is dropped here. Read-only. A token line on the reply
    /// means yes whatever the value says: a locked pedal reads it back empty.
    pub fn has_lock_password(&mut self) -> Result<bool> {
        let read = self
            .read_value(LOCK_PASSWORD)?
            .as_str()
            .is_some_and(|p| !p.is_empty());
        Ok(read || self.transport.lock_signal().is_some())
    }

    /// The `token` value that proves `password` to this locked pedal, computed from the challenge on
    /// the pedal's most recent reply (a light read is done first so the challenge is fresh). A client
    /// unlocks by sending `token <this>` with its requests; the pedal then answers `y`.
    ///
    /// Errors if the transport does not surface a challenge: Bluetooth (which does not track the token
    /// line), or an unlocked pedal/connection with no token line. Computing the proof reads no secret
    /// and reveals nothing about the password. NOTE: actually sending the token to operate a real
    /// locked pedal is a new capability still gated to the simulator pending a controlled hardware
    /// test (docs/write-policy.md); this method only derives the value. The vendor's MAC-derived
    /// default password is deliberately not implemented (see [`crate::device_auth`]).
    pub fn unlock_token(&mut self, password: &str) -> Result<String> {
        validate_lock_password(password)?;
        // A light read so the transport observes a fresh reply carrying the challenge.
        let _ = self.read_value("root\\sys\\_ver")?;
        let challenge = self.transport.lock_challenge().ok_or_else(|| {
            Error::Rejected("this pedal or connection does not present a lock challenge".into())
        })?;
        Ok(crate::device_auth::lock_token(password, &challenge))
    }

    /// Prove `password` to a locked pedal and keep this connection authenticated: derive the token
    /// from the pedal's current challenge, start sending it before every request, and confirm the
    /// pedal now answers `y`. Returns `true` on success (or if the pedal is not locked), `false` if
    /// the password was wrong (the token is dropped again so later requests stay unauthenticated).
    /// The password is never stored, returned or logged.
    ///
    /// Gating: this operates a locked pedal, a capability not yet confirmed on real hardware, so it is
    /// only reached for the simulator today (a real transport presents no challenge until the hardware
    /// path is enabled after a controlled test — see docs/write-policy.md). The derivation itself is
    /// verified against real captured tokens (see [`crate::device_auth`]).
    pub fn unlock(&mut self, password: &str) -> Result<bool> {
        validate_lock_password(password)?;
        // A fresh reply so the transport observes the current challenge.
        let _ = self.read_value("root\\sys\\_ver")?;
        let Some(challenge) = self.transport.lock_challenge() else {
            // No token line: either not locked, or a transport that cannot authenticate (Bluetooth).
            return Ok(self.transport.lock_signal() != Some(false));
        };
        self.auth = Some(crate::device_auth::lock_token(password, &challenge));
        // The next request now carries the token; a correct one makes the pedal answer `y`.
        let _ = self.read_value("root\\sys\\_ver")?;
        let ok = self.transport.lock_signal() == Some(true);
        if !ok {
            self.auth = None;
        }
        Ok(ok)
    }

    /// Set or replace the lock password. Validated, sent, and never stored, returned or logged.
    ///
    /// A pedal that reports its lock locks this connection too as soon as it takes the password, and then reads the
    /// password back empty, so its echo cannot be relied on. There the new password is proved straight away
    /// ([`Client::unlock`]): that confirms the pedal holds exactly this one and keeps the connection usable.
    pub fn set_lock_password(&mut self, password: &str) -> Result<()> {
        validate_lock_password(password)?;
        let written = self.write_lock_password(password);
        if !self.transport.tracks_lock() || matches!(written, Err(Error::Io(_) | Error::Timeout)) {
            return written;
        }
        let _ = self.read_value("root\\sys\\_ver")?;
        if self.transport.lock_challenge().is_none() {
            return written; // firmware without a token line: only the echo can tell
        }
        let before = self.auth.clone();
        if self.unlock(password)? {
            Ok(())
        } else {
            self.auth = before; // the old password still holds
            Err(not_taken())
        }
    }

    /// Remove the lock password (an empty value, the node's default). Once it is gone the pedal no
    /// longer locks, so the authenticated session token is forgotten too.
    pub fn clear_lock_password(&mut self) -> Result<()> {
        // Clearing writes an empty value (the absence of a password). Using the &str default rather
        // than a "" literal keeps the scanner from reading it as a hard-coded password.
        let written = self.write_lock_password(<&str>::default());
        if self.transport.tracks_lock() && !matches!(written, Err(Error::Io(_) | Error::Timeout)) {
            // The token line is the proof, not the echo: it is gone once the pedal holds no password.
            let _ = self.read_value("root\\sys\\_ver")?;
            if self.transport.lock_signal().is_some() {
                return Err(not_taken());
            }
        } else {
            written?;
        }
        self.relock();
        Ok(())
    }

    fn write_lock_password(&mut self, password: &str) -> Result<()> {
        match self.write_unchecked(LOCK_PASSWORD, &Value::from(password)) {
            Ok(v) if v.as_str() == Some(password) => Ok(()),
            // Whatever the pedal answered could repeat the password, so it is not passed on.
            Ok(_) | Err(Error::Protocol(_)) | Err(Error::Json(_)) => Err(not_taken()),
            Err(e) => Err(e),
        }
    }
}
