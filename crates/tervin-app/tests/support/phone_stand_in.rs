//! A phone made of a real P-256 key (#929). It says whatever a test tells it to, right or wrong, and
//! signs it. No real phone made any of these answers.

use base64::Engine;
use ring::rand::SystemRandom;
use ring::signature::{EcdsaKeyPair, KeyPair, ECDSA_P256_SHA256_ASN1_SIGNING};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

/// Written out again rather than taken from the code under test.
pub const PRESENT: u8 = 0x01;
pub const VERIFIED: u8 = 0x04;
const HAS_KEY: u8 = 0x40;

pub struct StandIn {
    pub id: Vec<u8>,
    key: EcdsaKeyPair,
}

/// What an answer says. Each field is one a test can make wrong.
#[derive(Clone)]
pub struct Says {
    pub kind: String,
    pub challenge: String,
    pub origin: String,
    pub relying_party: String,
    pub flags: u8,
    pub count: u32,
    pub cross_origin: bool,
}

fn url64(bytes: &[u8]) -> String {
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)
}

impl Says {
    pub fn right(kind: &str, host: &str, challenge: &str) -> Self {
        Self {
            kind: format!("webauthn.{kind}"),
            challenge: challenge.into(),
            origin: format!("https://{host}"),
            relying_party: host.into(),
            flags: PRESENT | VERIFIED,
            count: 0,
            cross_origin: false,
        }
    }

    fn client_data(&self) -> Vec<u8> {
        json!({
            "type": self.kind,
            "challenge": self.challenge,
            "origin": self.origin,
            "crossOrigin": self.cross_origin,
        })
        .to_string()
        .into_bytes()
    }

    fn head(&self, more: u8) -> Vec<u8> {
        let mut data = Sha256::digest(&self.relying_party).to_vec();
        data.push(self.flags | more);
        data.extend(self.count.to_be_bytes());
        data
    }
}

impl StandIn {
    pub fn new() -> Self {
        let random = SystemRandom::new();
        let signing = &ECDSA_P256_SHA256_ASN1_SIGNING;
        let made = EcdsaKeyPair::generate_pkcs8(signing, &random).unwrap();
        let key = EcdsaKeyPair::from_pkcs8(signing, made.as_ref(), &random).unwrap();
        let id = Sha256::digest(key.public_key().as_ref())[..20].to_vec();
        Self { id, key }
    }

    pub fn make(&self, says: &Says) -> Value {
        let mut data = says.head(HAS_KEY);
        data.extend([0; 16]);
        data.extend((self.id.len() as u16).to_be_bytes());
        data.extend(&self.id);
        let point = self.key.public_key().as_ref();
        // {1: 2, 3: -7, -1: 1, -2: x, -3: y}
        data.extend(b"\xa5\x01\x02\x03\x26\x20\x01\x21\x58\x20");
        data.extend(&point[1..33]);
        data.extend(b"\x22\x58\x20");
        data.extend(&point[33..]);
        json!({
            "client_data": url64(&says.client_data()),
            "authenticator_data": url64(&data),
        })
    }

    pub fn answer(&self, says: &Says) -> Value {
        let said = says.client_data();
        let data = says.head(0);
        let signed = [&data[..], &Sha256::digest(&said)].concat();
        let signature = self.key.sign(&SystemRandom::new(), &signed).unwrap();
        json!({
            "credential": url64(&self.id),
            "client_data": url64(&said),
            "authenticator_data": url64(&data),
            "signature": url64(signature.as_ref()),
            "user": url64(b"tervin-phone"),
        })
    }
}
