# Security policy

## Reporting a vulnerability

Please **do not open a public issue** for security problems.

Use GitHub's private reporting: **Security → Report a vulnerability** on
<https://github.com/MaesCorporation/OpenLab-Desktop/security/advisories/new>.

Include the OpenLab version, your OS, the steps to reproduce and the impact you observed. You can write in English
or French. We aim to acknowledge reports within 7 days and to publish a fix or a mitigation as soon as possible,
crediting you if you wish.

## Supported versions

Only the latest release receives security fixes.

## Scope

In scope: the desktop app, its local backend and API, the artifact sandbox, the remote-control pairing, data
storage and the update mechanism. The threat model, protections, tests and known open risks are documented in
[SECURITY_MODEL.md](SECURITY_MODEL.md) — please check the "open risks" section before reporting something already
listed there.

Out of scope: vulnerabilities in third-party model providers or MCP servers you choose to install, attacks that
require an already compromised operating system account, and social engineering.

---

# Politique de sécurité

Merci de **ne pas ouvrir de ticket public** pour un problème de sécurité. Utilisez le signalement privé de GitHub
(**Security → Report a vulnerability**) avec la version, le système, les étapes de reproduction et l'impact.
Réponse visée sous 7 jours. Seule la dernière version reçoit des correctifs. Le périmètre et les risques connus sont
décrits dans [SECURITY_MODEL.md](SECURITY_MODEL.md).
