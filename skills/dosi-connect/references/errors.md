# Telling the user about a problem

An error of dosi says what is wrong and what to change. First do what it says
yourself, when that needs nothing from the user. Tell them when it does, or
after three attempts that failed: three lines, in their language, without the
raw error or a stack trace, and with exactly one next step.

```
✗ <what happened, in the user's terms>
  Why: <one-sentence cause>
  Next: <one action>
```

What is the user's to do:

- **A secret is not filled in.** They replace the placeholder in
  `dosi-connections.yaml`, or put it in `~/.config/dosi/secrets.env`. Never in
  the chat.
- **The login is refused.** They check the user name and the password.
- **The login method is not supported.** They use a key pair or a password;
  offer the template.
- **The host cannot be reached.** VPN or proxy, the host and port, or the
  agent's permission to use the network.
- **A name could mean two things to the business.** Give the choices, the one
  you recommend first.

Two answers come from this plugin, not from dosi:

- `dosi_installing`: say nothing, wait about 5 seconds and run the same command
  again, up to 6 times.
- `install_failed`: dosi could not be downloaded. Its `hint` is the next step
  (in mainland China, `DOSI_SOURCE=oss`).
