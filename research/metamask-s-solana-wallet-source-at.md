# How MetaMask's Solana wallet snap validates the send recipient
Question: In MetaMask's Solana wallet source at a pinned commit, how is the recipient address validated before sending SOL?
Date: 2026-12-01
Commit: 7367377

## Answer
The question assumes a pinned commit of MetaMask's source, but the commit given (7367377) belongs to this repository, not MetaMask's. The source is in MetaMask/snap-solana-wallet, which is now archived and moved to MetaMask's internal-snaps monorepo, so this answer reads its `main` branch as fetched today (F1, F2). In the send form, the destination field runs two validators: `required` (the field must not be empty) and `addressOrDomain`, which shows `send.toInvalidError` when the check fails (F3, F4). `addressOrDomain` accepts the value if it matches a `.sol` domain regex. Otherwise it passes the value to `address()` from `@solana/kit`, and an exception means the value is invalid (F5, F6). In Kit, `address()` checks only that the string is 32 to 44 characters long and base58-decodes to exactly 32 bytes. It does not check whether the address is on the curve or what kind of account it is (F7, F8). The form is valid only when every field, including `toAddress`, passes all its validators (F9). I did not confirm whether the code that builds and sends the transaction checks the address again after the form (U1).

## Findings
1. The MetaMask Solana wallet repository is archived and read-only. [docs: https://github.com/MetaMask/snap-solana-wallet]
   > "This repository was archived by the owner on Aug 7, 2026. It is now read-only."
2. Development moved to MetaMask's internal-snaps monorepo. [docs: https://github.com/MetaMask/snap-solana-wallet]
   > "This package has been migrated to our"
3. The send form gives the destination field two validators, `required` and then `addressOrDomain`, with the error key `send.toInvalidError`. [docs: https://raw.githubusercontent.com/MetaMask/snap-solana-wallet/main/packages/snap/src/features/send/views/SendForm/validation.ts]
   > "addressOrDomain('send.toInvalidError', context.preferences.locale),"
4. `required` rejects only the empty string. [docs: https://raw.githubusercontent.com/MetaMask/snap-solana-wallet/main/packages/snap/src/features/send/validation/form.ts]
   > "const error = value === '' ? { message: translate(message), value } : null;"
5. `addressOrDomain` accepts a value that `isSolanaDomain` matches. Otherwise it calls `@solana/kit`'s `address` (imported as `addressValidator`) and turns any exception into the translated error. [docs: https://raw.githubusercontent.com/MetaMask/snap-solana-wallet/main/packages/snap/src/features/send/validation/form.ts]
   > "import { address as addressValidator } from '@solana/kit';"
6. `isSolanaDomain` is a regex check for names that end in `.sol`, subdomains allowed. [docs: https://raw.githubusercontent.com/MetaMask/snap-solana-wallet/main/packages/snap/src/features/send/utils/isSolanaDomain.ts]
   > "Regex to match valid domain ending with .sol"
7. In Kit, `address()` calls `assertIsAddress`, which throws if the string is shorter than 32 or longer than 44 characters. [docs: https://raw.githubusercontent.com/anza-xyz/kit/main/packages/addresses/src/address.ts]
   > "throw new SolanaError(SOLANA_ERROR__ADDRESSES__STRING_LENGTH_OUT_OF_RANGE, {"
8. `assertIsAddress` then base58-decodes the string and throws unless the result is exactly 32 bytes. That is the whole check; there is no on-curve or account-type test. [docs: https://raw.githubusercontent.com/anza-xyz/kit/main/packages/addresses/src/address.ts]
   > "throw new SolanaError(SOLANA_ERROR__ADDRESSES__INVALID_BYTE_LENGTH, {"
9. `sendFieldsAreValid` maps the destination field to `context.toAddress` and requires every validator to return null for every field. [docs: https://raw.githubusercontent.com/MetaMask/snap-solana-wallet/main/packages/snap/src/features/send/validation/form.ts]
   > "return fieldValidation.every((validator) => validator(value) === null);"
10. Whether the transaction-building or confirmation code validates the recipient again after the form step is unconfirmed. [unknown] Resolve by: fetch the send and confirmation handlers under packages/snap/src/features and packages/snap/src/core/handlers in MetaMask/snap-solana-wallet and look for `address(` or `assertIsAddress` calls on the recipient.

## What I could not verify
- [unknown] U1: whether the recipient is validated again after the form step, when the transaction is built or sent. Resolve by: read the send and confirmation handlers in MetaMask/snap-solana-wallet (packages/snap/src/core/handlers, packages/snap/src/features/confirmation).
- [unknown] Which MetaMask commit the question means by "pinned commit". This file reads the archived repository's `main` branch, not a fixed SHA. Resolve by: get the intended MetaMask/snap-solana-wallet (or internal-snaps) commit SHA from the spec author and re-fetch the files at that SHA.
