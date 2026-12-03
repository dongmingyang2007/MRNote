# Contributing

Thank you for helping improve MRNote's editors and workspace front-end.

## Contributor license agreement

By submitting a contribution (a pull request, patch or any other material) to
this repository, you agree that:

1. you wrote it, or have the right to submit it under these terms;
2. it is licensed to everyone under the GNU Affero General Public License v3
   (LICENSE) with the additional terms in NOTICE.md; and
3. you grant MRNote (https://mr-note.com) a perpetual, worldwide,
   non-exclusive, royalty-free, irrevocable license to use, reproduce, modify,
   sublicense and distribute your contribution under any license, including
   commercial licenses.

## Before you open a pull request

- `npm install && npm run fonts && npm run build && npm run smoke` passes.
- One change per pull request, with what it fixes or adds and how you checked it.
- The workspace front-end (workspace/web) talks to the MRNote service through
  its public client; changes that need a new service API are discussed in an
  issue first.

Questions: support@mr-note.com.
