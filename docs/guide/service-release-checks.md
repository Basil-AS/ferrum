# Native public release sources

The catalog can look up GitHub stable releases or public Docker Hub/GHCR
manifest digests directly, without a deployment updater for the remote side.
Choose the source in the web editor or configure it in YAML:
```yaml
services:
  - id: example-release
    name: Example release
    release:
      provider: github
      repository: example/application
    installed:
      file: /var/lib/example-service/version.txt
```
Providers accept `github` (owner/repository, latest stable release),
`dockerhub` (namespace/image, tag, including library/image for official
images), and `ghcr` (owner/image, tag). Use an installed version from a trusted
YAML source or set `release.installedVersion` manually in the editor. Omitting
it leaves status unknown, not automatically current. For OCI, compare the
same kind of digest (image index against index, manifest against manifest);
changing the digest is reported as different, not necessarily a newer image.
Stable numeric GitHub versions are compared; custom tags/prereleases report
different rather than guessing ordering.

Remote results are shared and cached for two hours; errors are retried after
15 minutes. The displayed check time refers to comparison with the installed
version, which may use a cached upstream result. Anonymous rate limits,
missing releases and unavailable/private repositories produce error status.
Private registry credentials, arbitrary registry hosts, redirects and remote
authentication realms are deliberately unsupported. Tokens are obtained
only from the fixed HTTPS authentication endpoint for each registry and
are only sent to that registry. Native checks do not download images, install
updates, or prove that manually entered installed versions match a guest.
