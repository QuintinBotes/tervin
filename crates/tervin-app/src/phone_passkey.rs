//! The check of a passkey's answer, for the phone's page (#929).
//!
//! WebAuthn Level 3, sections 7.1 and 7.2, for the one kind Tervin asks for: ES256, no attestation,
//! the person verified. The page passes on the authenticator's data and not the attestation round it,
//! which with `none` says nothing. Bytes in, and what is wrong with them out; nothing here keeps anything.
//! `ring` checks the signature. The rest is Tervin's own code, tried with answers the tests make
//! with real P-256 keys, and never yet with one a real phone made.

use base64::Engine;
use ring::signature::{UnparsedPublicKey, ECDSA_P256_SHA256_ASN1};
use serde::Deserialize;
use sha2::{Digest, Sha256};

/// Where a passkey is good: the `https` site at this name, and nowhere else.
pub struct Site<'a>(pub &'a str);

/// What the page passes on, each part in base64url as the browser's own JSON has it.
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Made {
    pub client_data: String,
    pub authenticator_data: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Answer {
    pub credential: String,
    pub client_data: String,
    pub authenticator_data: String,
    pub signature: String,
    /// The user the passkey says it was made for. A browser gives it where the person chose the
    /// passkey, which is a sign-in.
    #[serde(default)]
    pub user: Option<String>,
}

/// A passkey as it is kept: which one, and the key its answers are signed with.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Passkey {
    pub id: Vec<u8>,
    /// An uncompressed P-256 point, as `ring` reads one.
    pub key: Vec<u8>,
    /// The highest counter seen. A passkey that syncs keeps it at zero.
    pub count: u32,
    /// Whether it may sync to other devices, which is fixed when it is made.
    pub syncs: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Wrong {
    /// A part is missing, too short or not in the form the standard fixes.
    Form,
    /// Made for signing in where a new passkey was asked for, or the other way round.
    Type,
    Challenge,
    Origin,
    RelyingParty,
    /// Neither a face, a fingerprint nor a passcode was asked for.
    PersonNotVerified,
    Credential,
    /// Its user is not the one Tervin made it for.
    User,
    /// The counter did not go up, so there may be a copy of the passkey.
    Counter,
    Signature,
}

/// Bits of the flags: somebody was there, and they were known by a face, a finger or a passcode.
const PRESENT: u8 = 1 << 0;
const VERIFIED: u8 = 1 << 2;
/// It may sync, and it does now.
const MAY_SYNC: u8 = 1 << 3;
const SYNCED: u8 = 1 << 4;
const HAS_KEY: u8 = 1 << 6;
const HAS_EXTENSIONS: u8 = 1 << 7;

/// The site's digest, the flags and the counter.
const HEAD: usize = 37;

/// An ES256 public key as COSE writes one: a map of five, `kty` 2, `alg` -7, `crv` 1, then `x` and
/// `y` of 32 bytes each. WebAuthn (6.5.1.1) asks for CTAP2's canonical form and allows no other
/// entry, so there is one spelling of it and it is compared, with no CBOR reader.
const COSE_X: [u8; 10] = [0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 0x20];
const COSE_Y: [u8; 3] = [0x22, 0x58, 0x20];

/// The one user a passkey is made for. The same at every pairing, so a phone that pairs again puts
/// the new passkey in the old one's place.
pub const USER: &str = "tervin-phone";

/// The longest a credential's id may be, by the standard.
const LONGEST_ID: usize = 1023;

pub fn url64(bytes: &[u8]) -> String {
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)
}

fn bytes(text: &str) -> Result<Vec<u8>, Wrong> {
    (base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(text)).map_err(|_| Wrong::Form)
}

/// What the browser says it was asked, by whom.
#[derive(Deserialize)]
struct ClientData {
    r#type: String,
    challenge: String,
    origin: String,
    #[serde(default, rename = "crossOrigin")]
    cross_origin: bool,
}

/// The challenge an answer is for, to find what Tervin filed under it. Proves nothing by itself.
pub fn challenge_of(client_data: &str) -> Result<String, Wrong> {
    let said: ClientData = serde_json::from_slice(&bytes(client_data)?).map_err(|_| Wrong::Form)?;
    Ok(said.challenge)
}

fn client_data(raw: &[u8], site: &Site, kind: &str, challenge: &str) -> Result<(), Wrong> {
    let said: ClientData = serde_json::from_slice(raw).map_err(|_| Wrong::Form)?;
    if said.r#type != kind {
        return Err(Wrong::Type);
    }
    if said.challenge != challenge {
        return Err(Wrong::Challenge);
    }
    // In a frame of another site's page the person would not see whose question it is.
    if said.origin != format!("https://{}", site.0) || said.cross_origin {
        return Err(Wrong::Origin);
    }
    Ok(())
}

/// The flags, once the site and the person are checked.
fn head(data: &[u8], site: &Site) -> Result<u8, Wrong> {
    if data.len() < HEAD {
        return Err(Wrong::Form);
    }
    if data[..32] != Sha256::digest(site.0)[..] {
        return Err(Wrong::RelyingParty);
    }
    let flags = data[32];
    if flags & (PRESENT | VERIFIED) != PRESENT | VERIFIED {
        return Err(Wrong::PersonNotVerified);
    }
    if flags & (MAY_SYNC | SYNCED) == SYNCED {
        return Err(Wrong::Form);
    }
    Ok(flags)
}

fn count(data: &[u8]) -> Result<u32, Wrong> {
    let bytes = data.get(33..HEAD).and_then(|b| b.try_into().ok());
    bytes.map(u32::from_be_bytes).ok_or(Wrong::Form)
}

/// A new passkey, made for `challenge`.
pub fn made(site: &Site, challenge: &str, made: &Made) -> Result<Passkey, Wrong> {
    client_data(
        &bytes(&made.client_data)?,
        site,
        "webauthn.create",
        challenge,
    )?;
    let data = bytes(&made.authenticator_data)?;
    let flags = head(&data, site)?;
    if flags & HAS_KEY == 0 {
        return Err(Wrong::Form);
    }
    // After the head: the authenticator's model (16 bytes, which is not kept), the id's length, the
    // id and the key.
    let rest = data.get(HEAD + 16..).ok_or(Wrong::Form)?;
    let (length, rest) = rest.split_first_chunk::<2>().ok_or(Wrong::Form)?;
    let length = usize::from(u16::from_be_bytes(*length));
    if length == 0 || length > LONGEST_ID {
        return Err(Wrong::Form);
    }
    let (id, rest) = rest.split_at_checked(length).ok_or(Wrong::Form)?;
    let rest = rest.strip_prefix(&COSE_X).ok_or(Wrong::Form)?;
    let (x, rest) = rest.split_at_checked(32).ok_or(Wrong::Form)?;
    let rest = rest.strip_prefix(&COSE_Y).ok_or(Wrong::Form)?;
    let (y, rest) = rest.split_at_checked(32).ok_or(Wrong::Form)?;
    if !rest.is_empty() && flags & HAS_EXTENSIONS == 0 {
        return Err(Wrong::Form);
    }
    Ok(Passkey {
        id: id.to_vec(),
        key: [&[0x04], x, y].concat(),
        count: count(&data)?,
        syncs: flags & MAY_SYNC != 0,
    })
}

/// An answer to `challenge` by `passkey`, with the person verified. Its counter is handed back, for
/// the next answer to be above. `chosen` is where the person picked the passkey, so that whose it is
/// has to be said by the passkey.
pub fn answered(
    site: &Site,
    challenge: &str,
    passkey: &Passkey,
    answer: &Answer,
    chosen: bool,
) -> Result<u32, Wrong> {
    if bytes(&answer.credential)? != passkey.id {
        return Err(Wrong::Credential);
    }
    match &answer.user {
        Some(user) if bytes(user)? == USER.as_bytes() => {}
        None if !chosen => {}
        _ => return Err(Wrong::User),
    }
    let said = bytes(&answer.client_data)?;
    client_data(&said, site, "webauthn.get", challenge)?;
    let mut signed = bytes(&answer.authenticator_data)?;
    let flags = head(&signed, site)?;
    if (flags & MAY_SYNC != 0) != passkey.syncs {
        return Err(Wrong::Form);
    }
    let count = count(&signed)?;
    signed.extend_from_slice(&Sha256::digest(&said));
    UnparsedPublicKey::new(&ECDSA_P256_SHA256_ASN1, &passkey.key)
        .verify(&signed, &bytes(&answer.signature)?)
        .map_err(|_| Wrong::Signature)?;
    if (count, passkey.count) != (0, 0) && count <= passkey.count {
        return Err(Wrong::Counter);
    }
    Ok(count)
}

#[cfg(test)]
#[path = "../tests/support/phone_stand_in.rs"]
mod stand_in;

#[cfg(test)]
mod tests {
    use super::stand_in::{Says, StandIn};
    use super::*;

    const HOST: &str = "desk.example.ts.net";
    const ASKED: &str = "Y2hhbGxlbmdl";

    fn make(phone: &StandIn, says: &Says) -> Made {
        serde_json::from_value(phone.make(says)).unwrap()
    }

    fn answer(phone: &StandIn, says: &Says) -> Answer {
        serde_json::from_value(phone.answer(says)).unwrap()
    }

    fn paired() -> (StandIn, Passkey) {
        let phone = StandIn::new();
        let made = make(&phone, &Says::right("create", HOST, ASKED));
        let passkey = super::made(&Site(HOST), ASKED, &made).unwrap();
        assert_eq!(passkey.id, phone.id);
        (phone, passkey)
    }

    type Broken = (fn(&mut Says), Wrong);

    /// Every field the browser and the authenticator fill in, each made wrong alone.
    const BROKEN: [Broken; 8] = [
        (|s| s.kind = "payment.get".into(), Wrong::Type),
        (|s| s.challenge = "b3RoZXI".into(), Wrong::Challenge),
        (|s| s.origin = "https://evil.example".into(), Wrong::Origin),
        (
            |s| s.origin = "http://desk.example.ts.net".into(),
            Wrong::Origin,
        ),
        (|s| s.cross_origin = true, Wrong::Origin),
        (
            |s| s.relying_party = "evil.example".into(),
            Wrong::RelyingParty,
        ),
        (|s| s.flags = PRESENT, Wrong::PersonNotVerified),
        (|s| s.flags = VERIFIED, Wrong::PersonNotVerified),
    ];

    #[test]
    fn a_right_answer_is_taken_and_one_wrong_in_any_field_is_not() {
        let (phone, passkey) = paired();
        let says = Says::right("get", HOST, ASKED);
        let check = |given: &Answer| answered(&Site(HOST), ASKED, &passkey, given, true);
        assert_eq!(check(&answer(&phone, &says)), Ok(0));

        for (break_it, wrong) in BROKEN {
            let mut says = says.clone();
            break_it(&mut says);
            // Signed by the right key, so the field itself is what is refused.
            assert_eq!(check(&answer(&phone, &says)), Err(wrong));
        }
        let making = Says::right("create", HOST, ASKED);
        assert_eq!(check(&answer(&phone, &making)), Err(Wrong::Type));

        let good = answer(&phone, &says);
        let other = answer(&StandIn::new(), &says);
        let forged = |f: &dyn Fn(&mut Answer)| {
            let mut answer = good.clone();
            f(&mut answer);
            check(&answer)
        };
        assert_eq!(check(&other), Err(Wrong::Credential));
        assert_eq!(
            forged(&|a| a.signature.clone_from(&other.signature)),
            Err(Wrong::Signature)
        );
        // Changed after it was signed: the counter, which nothing else reads.
        assert_eq!(
            forged(&|a| {
                let mut data = bytes(&a.authenticator_data).unwrap();
                data[36] ^= 1;
                a.authenticator_data = url64(&data);
            }),
            Err(Wrong::Signature)
        );
        for wreck in [
            |a: &mut Answer| a.authenticator_data = url64(&[0; 36]),
            |a: &mut Answer| a.client_data = url64(b"{}"),
            |a: &mut Answer| a.signature = "not base64url!".into(),
        ] {
            assert_eq!(forged(&wreck), Err(Wrong::Form));
        }
        assert_eq!(
            forged(&|a| a.signature = String::new()),
            Err(Wrong::Signature)
        );
    }

    #[test]
    fn a_passkeys_user_its_counter_and_whether_it_syncs_are_held_to_what_it_was_made_with() {
        let (phone, mut passkey) = paired();
        let says = Says::right("get", HOST, ASKED);
        let check = |passkey: &Passkey, given: &Answer, chosen| {
            answered(&Site(HOST), ASKED, passkey, given, chosen)
        };
        // Named where the person chose it, and never another's.
        let good = answer(&phone, &says);
        let unnamed = Answer {
            user: None,
            ..good.clone()
        };
        assert_eq!(check(&passkey, &unnamed, true), Err(Wrong::User));
        assert_eq!(check(&passkey, &unnamed, false), Ok(0));
        let other = Answer {
            user: Some(url64(b"another")),
            ..good
        };
        assert_eq!(check(&passkey, &other, true), Err(Wrong::User));
        assert_eq!(check(&passkey, &other, false), Err(Wrong::User));

        let counted = |count| {
            let says = Says {
                count,
                ..says.clone()
            };
            answer(&phone, &says)
        };
        assert_eq!(check(&passkey, &counted(7), true), Ok(7));
        passkey.count = 7;
        assert_eq!(check(&passkey, &counted(8), true), Ok(8));
        for not_above in [7, 6, 0] {
            let checked = check(&passkey, &counted(not_above), true);
            assert_eq!(checked, Err(Wrong::Counter));
        }

        // Says it is synced and may not be, and says it may be when it was made so that it may not.
        for (flags, syncs) in [
            (SYNCED, false),
            (SYNCED, true),
            (MAY_SYNC, false),
            (0, true),
        ] {
            let mut says = says.clone();
            says.flags |= flags;
            passkey.syncs = syncs;
            passkey.count = 0;
            let checked = check(&passkey, &answer(&phone, &says), true);
            assert_eq!(checked, Err(Wrong::Form));
        }
        let mut making = Says::right("create", HOST, ASKED);
        making.flags |= MAY_SYNC | SYNCED;
        let made = super::made(&Site(HOST), ASKED, &make(&phone, &making)).unwrap();
        assert!(made.syncs);
    }

    #[test]
    fn a_new_passkey_wrong_in_any_field_is_not_taken() {
        let phone = StandIn::new();
        let says = Says::right("create", HOST, ASKED);
        let check = |given: &Made| made(&Site(HOST), ASKED, given);
        for (break_it, wrong) in BROKEN {
            let mut says = says.clone();
            break_it(&mut says);
            assert_eq!(check(&make(&phone, &says)), Err(wrong));
        }
        assert_eq!(
            check(&make(&phone, &Says::right("get", HOST, ASKED))),
            Err(Wrong::Type)
        );

        let good = make(&phone, &says);
        let data = bytes(&good.authenticator_data).unwrap();
        let key_at = HEAD + 16 + 2 + phone.id.len();
        let with = |f: &dyn Fn(&mut Vec<u8>)| {
            let mut data = data.clone();
            f(&mut data);
            check(&Made {
                authenticator_data: url64(&data),
                ..good.clone()
            })
        };
        for end in 0..data.len() {
            assert!(with(&|d| d.truncate(end)).is_err(), "cut at {end}");
        }
        // Another algorithm, an id of no length, one said to be longer than all there is, a key it
        // does not say it has, and bytes after the key it does not account for.
        assert_eq!(with(&|d| d[key_at + 4] = 0x27), Err(Wrong::Form));
        assert_eq!(with(&|d| d[HEAD + 17] = 0), Err(Wrong::Form));
        assert_eq!(with(&|d| d[HEAD + 16] = 0xff), Err(Wrong::Form));
        assert_eq!(with(&|d| d[32] &= !HAS_KEY), Err(Wrong::Form));
        assert_eq!(with(&|d| d.push(0)), Err(Wrong::Form));
        assert!(with(&|d| {
            d[32] |= HAS_EXTENSIONS;
            d.push(0xa0);
        })
        .is_ok());
    }
}
