//! The notebook is sealed with a random key that only the system keychain holds: Keychain on
//! macOS, the Secret Service (GNOME Keyring, KWallet) on Linux. Windows uses DPAPI in shell.rs.
use super::Result;
use chacha20poly1305::{
    Key, XChaCha20Poly1305, XNonce,
    aead::{Aead, Generate, KeyInit},
};
use keyring::{Entry, Error};

const NONCE: usize = 24;

pub fn protect(bytes: &[u8], encrypt: bool) -> Result<Vec<u8>> {
    let key = key(encrypt)?;
    if encrypt {
        seal(&key, bytes)
    } else {
        open(&key, bytes)
    }
}

fn key(create: bool) -> Result<Key> {
    let locked = |e: Error| format!("The system keychain is unavailable or locked. {e}");
    let entry = Entry::new("com.fasttalk.app", "notebook").map_err(locked)?;
    match entry.get_secret() {
        Ok(secret) => Key::try_from(secret.as_slice())
            .map_err(|_| "The notebook key in the system keychain is damaged.".into()),
        Err(Error::NoEntry) if create => {
            let key = Key::generate();
            entry.set_secret(&key).map_err(locked)?;
            Ok(key)
        }
        Err(Error::NoEntry) => {
            Err("The key for this notebook is missing from the system keychain.".into())
        }
        Err(e) => Err(locked(e)),
    }
}

fn seal(key: &Key, text: &[u8]) -> Result<Vec<u8>> {
    let nonce = XNonce::generate();
    let sealed = XChaCha20Poly1305::new(key)
        .encrypt(&nonce, text)
        .map_err(|_| "Could not encrypt the notebook.")?;
    Ok([nonce.as_slice(), &sealed].concat())
}

fn open(key: &Key, data: &[u8]) -> Result<Vec<u8>> {
    let damaged = "The notebook file is damaged or belongs to another user.";
    let (nonce, sealed) = data.split_at_checked(NONCE).ok_or(damaged)?;
    let nonce = XNonce::try_from(nonce).map_err(|_| damaged)?;
    XChaCha20Poly1305::new(key)
        .decrypt(&nonce, sealed)
        .map_err(|_| damaged.into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn sealed_notebooks_open_only_with_their_key() {
        let key = Key::generate();
        let mut sealed = seal(&key, b"project preferences").unwrap();
        assert!(!sealed.windows(7).any(|part| part == b"project"));
        assert_eq!(open(&key, &sealed).unwrap(), b"project preferences");
        assert!(open(&Key::generate(), &sealed).is_err());
        *sealed.last_mut().unwrap() ^= 1;
        assert!(open(&key, &sealed).is_err());
        assert!(open(&key, b"short").is_err());
    }
}
