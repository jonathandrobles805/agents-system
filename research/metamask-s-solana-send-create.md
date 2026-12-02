# MetaMask Solana send and recipient ATA creation
Question: Does MetaMask's Solana send create the recipient's associated token account when it is missing?
Date: 2026-12-01
Commit: 7367377

## Answer
Yes, in the Solana Wallet Snap source on GitHub: when the recipient is a plain wallet (system account), the SPL token send derives the recipient's associated token account and adds an idempotent "create ATA" instruction, paid by the sender, before the transfer (F1, F2, F3). This works for both classic SPL Token and Token-2022 mints (F4), and the compute budget is sized for the ATA-creation case (F5). If the recipient address is itself a token account, no ATA is created; the tokens go straight to it, and the send fails if its mint differs (F6). Unsupported recipients are rejected (F7). That repository is archived and development moved to a different monorepo, so whether the snap MetaMask ships today still does this was not checked (F8).

## Findings
1. For a system-account recipient, the SPL send derives the recipient's ATA address from the mint, recipient and token program. [docs: https://raw.githubusercontent.com/MetaMask/snap-solana-wallet/main/packages/snap/src/core/services/send/SendSplTokenBuilder.ts]
   > "// If the recipient is a system account, we send the tokens to the related ATA"
2. It then adds an instruction that creates the recipient's ATA if it doesn't exist. [docs: https://raw.githubusercontent.com/MetaMask/snap-solana-wallet/main/packages/snap/src/core/services/send/SendSplTokenBuilder.ts]
   > "// Add an instruction that creates the recipient's ATA if it doesn't exist"
3. The create instruction is the idempotent variant, the sender is the payer, and a transfer to the recipient's ATA follows it. [docs: https://raw.githubusercontent.com/MetaMask/snap-solana-wallet/main/packages/snap/src/core/services/send/SendSplTokenBuilder.ts]
   > "getCreateAssociatedTokenIdempotentInstruction,"
4. Token-2022 mints use the Token-2022 version of the same idempotent create instruction. [docs: https://raw.githubusercontent.com/MetaMask/snap-solana-wallet/main/packages/snap/src/core/services/send/SendSplTokenBuilder.ts]
   > "? getCreateAssociatedTokenIdempotentInstruction2022"
5. The compute unit limit of 40,000 is sized to cover creating the recipient's ATA. [docs: https://raw.githubusercontent.com/MetaMask/snap-solana-wallet/main/packages/snap/src/core/services/send/SendSplTokenBuilder.ts]
   > "but requires ~35,000+ compute units when"
6. If the recipient is a token account, the tokens go directly to it with no ATA creation, and a mint mismatch throws an error. [docs: https://raw.githubusercontent.com/MetaMask/snap-solana-wallet/main/packages/snap/src/core/services/send/SendSplTokenBuilder.ts]
   > "// If the recipient is a token account, we send the tokens to it directly"
7. Recipients classified as unsupported are rejected before any transaction is built. [docs: https://raw.githubusercontent.com/MetaMask/snap-solana-wallet/main/packages/snap/src/core/services/send/SendSplTokenBuilder.ts]
   > "// Early-return to prevent the send if the recipient is unsupported to avoid permanent loss of funds"
8. The snap-solana-wallet repository is archived, and development moved to the internal-snaps monorepo. [docs: https://github.com/MetaMask/snap-solana-wallet]
   > "This package has been migrated to our"
9. Whether the snap version MetaMask ships now (built from internal-snaps) keeps this behaviour. [unknown] Resolve by: read SendSplTokenBuilder in the internal-snaps repository, or unpack the latest published @metamask/solana-wallet-snap bundle from npm and search it for the CreateAssociatedTokenIdempotent instruction.

## What I could not verify
- [unknown] Whether the snap MetaMask ships today, built from internal-snaps, still creates the recipient ATA. Resolve by: inspect the latest @metamask/solana-wallet-snap npm bundle or the internal-snaps source for the send builder.
