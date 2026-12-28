# T008: with a real phone over a real tailnet

**Not done yet.** Nobody has opened the page on a phone. Until this is filled in, everything below is unverified, and
Settings says of a phone only when it last signed in.

What you need: Tailscale signed in on the Mac and on the phone, with MagicDNS and HTTPS certificates on in the Tailscale
admin page (DNS). HTTPS makes the Mac's name public in the certificate logs.

| # | Do | Expect | Seen |
|---|---|---|---|
| 1 | Mac: Settings, Approvals, Phone, switch on | A port, a `tailscale serve` line and an address | |
| 2 | Mac: `tailscale serve status` | Nothing you need is served at that name on port 443; the line would replace it | |
| 3 | Mac: run the line shown | Tailscale answers with the same address | |
| 4 | Phone, Wi-Fi off: open the address | The page, with no certificate warning | |
| 5 | Mac: Pair a phone. Phone: Pair this phone, type the code and a name | The phone asks for a face, a finger or the passcode and makes a passkey | |
| 6 | Phone: sign in, before answering at the Mac | "No phone is paired" | |
| 7 | Mac: Yes, pair it, with your own Tailscale name shown under the question | The phone is listed as paired | |
| 8 | Phone: Sign in with your passkey | A face, a finger or the passcode, then "Nothing is waiting", and Settings says when it signed in | |
| 9 | Mac: have an agent ask to run `rm -rf` on a scratch folder, and leave the question | Nothing yet | |
| 10 | Phone: Look again | "Thread 1", the agent, a command, the risk. No command, title or project | |
| 11 | Phone: Refuse | The same again, then "Refused: Thread 1". The folder is still there and the agent says it was refused | |
| 12 | Mac: the audit | `paired phone "<name>"`, requested and denied | |
| 13 | Phone: ask again, and answer at the Mac before pressing Refuse | "Was answered already", nothing done | |
| 14 | Mac: Forget this phone, with the page open. Phone: Look again | The rows go, and it cannot sign in | |
| 15 | Mac: `tailscale serve --https=443 off`, and the switch off | The page no longer loads | |

Write down as well: the phone and its browser; whether the prompt opens after the short wait for the challenge (Safari can
refuse a passkey prompt it does not tie to a tap); whether signing in offers one passkey or a choice; and how a request that waited
for hours takes its refusal.
