# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.1.1] - 2026-12-22

- Maintenance release, no functional change.

## [1.1.0] - 2026-12-11

### Added

- First version of the Fermax integration, created from the Gladys JavaScript template.
- Fermax Blue cloud client: login with the account of the mobile app (OAuth client credentials provided by the user), automatic token renewal.
- One device per intercom paired to the account: a button per door, the F1 button, the visitor photo switch, the connection state, the Wi-Fi signal and the last door opening, read at a configurable interval.
- Scene triggers `door_opened` (from the opening history; the openings asked by Gladys are not reported) and `connection_changed`.
- Scene actions `open_door`, `press_f1`, `call_guard` and `refresh_status`.
- Dashboard widget `intercom`: last openings, connection, Wi-Fi signal, visitor photo, door and F1 buttons.
- "Test the connection" button in the configuration.
- Manifest, messages and documentation in English, French, German and Spanish; cover image.

### Changed

- `@gladysassistant/integration-sdk` checked at its latest version, 0.16.1.

### Removed

- The example devices, the Open-Meteo weather driver, and their manifest entries, tests and documentation.

[Unreleased]: https://github.com/prohand/gladys-fermax/compare/v1.1.1...HEAD
[1.1.1]: https://github.com/prohand/gladys-fermax/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/prohand/gladys-fermax/releases/tag/v1.1.0
