import * as anchor from "@coral-xyz/anchor";
import { Program, BN } from "@coral-xyz/anchor";
import {
  createMint,
  createAccount,
  mintTo,
  getAccount,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import { Keypair, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { assert } from "chai";

// Import du type IDL généré par Anchor build
import { Staking } from "../target/types/staking";

describe("staking", () => {
  // Connexion au validator local via l'environnement Anchor
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);

  const program = anchor.workspace.Staking as Program<Staking>;
  const connection = provider.connection;
  const wallet = provider.wallet as anchor.Wallet;

  // Keypairs pour les mints
  let stakeMintKeypair: Keypair;
  let rewardMintKeypair: Keypair;
  let stakeMint: PublicKey;
  let rewardMint: PublicKey;

  // Comptes token de l'utilisateur
  let userStakeAccount: PublicKey;
  let userRewardAccount: PublicKey;
  // Compte de récompense de l'autorité (pour fund_rewards)
  let authorityRewardAccount: PublicKey;

  // PDAs
  let stakingPoolPDA: PublicKey;
  let stakingPoolBump: number;
  let vaultPDA: PublicKey;
  let rewardVaultPDA: PublicKey;
  let userStakePDA: PublicKey;

  // Paramètres de test
  const REWARD_RATE_BPS = new BN(1000); // 10% par an
  const STAKE_AMOUNT = new BN(1_000_000); // 1 token (6 décimales)
  const FUND_AMOUNT = new BN(10_000_000); // 10 tokens pour les récompenses

  before(async () => {
    // Airdrop SOL sur le wallet de test
    const sig = await connection.requestAirdrop(
      wallet.publicKey,
      10 * LAMPORTS_PER_SOL
    );
    await connection.confirmTransaction(sig);

    // Créer les mints SPL
    stakeMintKeypair = Keypair.generate();
    rewardMintKeypair = Keypair.generate();

    stakeMint = await createMint(
      connection,
      wallet.payer,
      wallet.publicKey, // mint authority
      wallet.publicKey, // freeze authority
      6,               // décimales
      stakeMintKeypair
    );

    rewardMint = await createMint(
      connection,
      wallet.payer,
      wallet.publicKey,
      wallet.publicKey,
      6,
      rewardMintKeypair
    );

    // Créer les comptes token de l'utilisateur / autorité
    userStakeAccount = await createAccount(
      connection,
      wallet.payer,
      stakeMint,
      wallet.publicKey
    );
    userRewardAccount = await createAccount(
      connection,
      wallet.payer,
      rewardMint,
      wallet.publicKey
    );
    authorityRewardAccount = await createAccount(
      connection,
      wallet.payer,
      rewardMint,
      wallet.publicKey
    );

    // Mint des tokens vers les comptes de test
    await mintTo(
      connection,
      wallet.payer,
      stakeMint,
      userStakeAccount,
      wallet.publicKey,
      STAKE_AMOUNT.muln(10).toNumber() // 10x pour avoir de la marge
    );
    await mintTo(
      connection,
      wallet.payer,
      rewardMint,
      authorityRewardAccount,
      wallet.publicKey,
      FUND_AMOUNT.toNumber()
    );

    // Dériver les PDAs
    [stakingPoolPDA, stakingPoolBump] = PublicKey.findProgramAddressSync(
      [Buffer.from("staking_pool"), stakeMint.toBuffer()],
      program.programId
    );
    [vaultPDA] = PublicKey.findProgramAddressSync(
      [Buffer.from("vault"), stakeMint.toBuffer()],
      program.programId
    );
    [rewardVaultPDA] = PublicKey.findProgramAddressSync(
      [Buffer.from("reward_vault"), stakeMint.toBuffer()],
      program.programId
    );
    [userStakePDA] = PublicKey.findProgramAddressSync(
      [
        Buffer.from("user_stake"),
        stakingPoolPDA.toBuffer(),
        wallet.publicKey.toBuffer(),
      ],
      program.programId
    );
  });

  // ───────────────────────────────────────────────────────────────────────────
  // Tests
  // ───────────────────────────────────────────────────────────────────────────

  it("Initialise le pool de staking", async () => {
    await program.methods
      .initializePool(REWARD_RATE_BPS)
      .accounts({
        stakingPool: stakingPoolPDA,
        stakeMint,
        rewardMint,
        vault: vaultPDA,
        rewardVault: rewardVaultPDA,
        authority: wallet.publicKey,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: anchor.web3.SystemProgram.programId,
        rent: anchor.web3.SYSVAR_RENT_PUBKEY,
      })
      .rpc();

    const pool = await program.account.stakingPool.fetch(stakingPoolPDA);

    assert.equal(pool.authority.toString(), wallet.publicKey.toString());
    assert.equal(pool.stakeMint.toString(), stakeMint.toString());
    assert.equal(pool.rewardMint.toString(), rewardMint.toString());
    assert.equal(pool.rewardRateBps.toNumber(), REWARD_RATE_BPS.toNumber());
    assert.equal(pool.totalStaked.toNumber(), 0);

    console.log(
      `  Pool initialisé : ${stakingPoolPDA.toString()}`
    );
    console.log(`  Taux de récompense : ${pool.rewardRateBps} bps/an`);
  });

  it("Alimente le reward vault", async () => {
    const rewardVaultBefore = await getAccount(connection, rewardVaultPDA);
    assert.equal(Number(rewardVaultBefore.amount), 0);

    await program.methods
      .fundRewards(FUND_AMOUNT)
      .accounts({
        stakingPool: stakingPoolPDA,
        rewardVault: rewardVaultPDA,
        authorityRewardAccount,
        authority: wallet.publicKey,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .rpc();

    const rewardVaultAfter = await getAccount(connection, rewardVaultPDA);
    assert.equal(
      Number(rewardVaultAfter.amount),
      FUND_AMOUNT.toNumber(),
      "Le reward vault doit contenir les fonds déposés"
    );

    console.log(
      `  Reward vault alimenté : ${rewardVaultAfter.amount} tokens`
    );
  });

  it("Stake des tokens", async () => {
    const userBalanceBefore = await getAccount(connection, userStakeAccount);
    const vaultBalanceBefore = await getAccount(connection, vaultPDA);

    await program.methods
      .stake(STAKE_AMOUNT)
      .accounts({
        stakingPool: stakingPoolPDA,
        userStake: userStakePDA,
        vault: vaultPDA,
        userTokenAccount: userStakeAccount,
        owner: wallet.publicKey,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: anchor.web3.SystemProgram.programId,
        rent: anchor.web3.SYSVAR_RENT_PUBKEY,
      })
      .rpc();

    const userBalanceAfter = await getAccount(connection, userStakeAccount);
    const vaultBalanceAfter = await getAccount(connection, vaultPDA);
    const userStakeAccount_ = await program.account.userStake.fetch(userStakePDA);
    const pool = await program.account.stakingPool.fetch(stakingPoolPDA);

    assert.equal(
      Number(userBalanceBefore.amount) - Number(userBalanceAfter.amount),
      STAKE_AMOUNT.toNumber(),
      "Les tokens doivent être déduits du compte utilisateur"
    );
    assert.equal(
      Number(vaultBalanceAfter.amount) - Number(vaultBalanceBefore.amount),
      STAKE_AMOUNT.toNumber(),
      "Le vault doit recevoir les tokens"
    );
    assert.equal(
      userStakeAccount_.amount.toNumber(),
      STAKE_AMOUNT.toNumber(),
      "Le compte UserStake doit refléter le montant staké"
    );
    assert.equal(
      pool.totalStaked.toNumber(),
      STAKE_AMOUNT.toNumber(),
      "Le total staké du pool doit être mis à jour"
    );

    console.log(`  Tokens stakés : ${userStakeAccount_.amount.toString()}`);
  });

  it("Refuse un stake de montant nul", async () => {
    try {
      await program.methods
        .stake(new BN(0))
        .accounts({
          stakingPool: stakingPoolPDA,
          userStake: userStakePDA,
          vault: vaultPDA,
          userTokenAccount: userStakeAccount,
          owner: wallet.publicKey,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: anchor.web3.SystemProgram.programId,
          rent: anchor.web3.SYSVAR_RENT_PUBKEY,
        })
        .rpc();
      assert.fail("Devrait lever une erreur ZeroAmount");
    } catch (err: any) {
      assert.include(err.message, "ZeroAmount");
      console.log("  Erreur ZeroAmount correctement levée");
    }
  });

  it("Unstake une partie des tokens", async () => {
    const unstakeAmount = STAKE_AMOUNT.divn(2); // Retirer la moitié

    const userBalanceBefore = await getAccount(connection, userStakeAccount);

    await program.methods
      .unstake(unstakeAmount)
      .accounts({
        stakingPool: stakingPoolPDA,
        userStake: userStakePDA,
        vault: vaultPDA,
        userTokenAccount: userStakeAccount,
        owner: wallet.publicKey,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: anchor.web3.SystemProgram.programId,
      })
      .rpc();

    const userBalanceAfter = await getAccount(connection, userStakeAccount);
    const userStakeData = await program.account.userStake.fetch(userStakePDA);
    const pool = await program.account.stakingPool.fetch(stakingPoolPDA);

    assert.equal(
      Number(userBalanceAfter.amount) - Number(userBalanceBefore.amount),
      unstakeAmount.toNumber(),
      "L'utilisateur doit récupérer les tokens unstakés"
    );
    assert.equal(
      userStakeData.amount.toNumber(),
      STAKE_AMOUNT.toNumber() - unstakeAmount.toNumber(),
      "Le montant staké restant doit être correct"
    );
    assert.equal(
      pool.totalStaked.toNumber(),
      STAKE_AMOUNT.toNumber() - unstakeAmount.toNumber(),
      "Le total staked du pool doit être mis à jour"
    );

    console.log(`  Tokens restants stakés : ${userStakeData.amount.toString()}`);
  });

  it("Refuse un unstake supérieur au solde", async () => {
    const tooMuch = STAKE_AMOUNT.muln(100);
    try {
      await program.methods
        .unstake(tooMuch)
        .accounts({
          stakingPool: stakingPoolPDA,
          userStake: userStakePDA,
          vault: vaultPDA,
          userTokenAccount: userStakeAccount,
          owner: wallet.publicKey,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: anchor.web3.SystemProgram.programId,
        })
        .rpc();
      assert.fail("Devrait lever une erreur InsufficientStake");
    } catch (err: any) {
      assert.include(err.message, "InsufficientStake");
      console.log("  Erreur InsufficientStake correctement levée");
    }
  });

  it("Stake à nouveau (accumulation de récompenses)", async () => {
    // Staker à nouveau pour accumuler des récompenses
    const additionalAmount = STAKE_AMOUNT.divn(2);

    await program.methods
      .stake(additionalAmount)
      .accounts({
        stakingPool: stakingPoolPDA,
        userStake: userStakePDA,
        vault: vaultPDA,
        userTokenAccount: userStakeAccount,
        owner: wallet.publicKey,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: anchor.web3.SystemProgram.programId,
        rent: anchor.web3.SYSVAR_RENT_PUBKEY,
      })
      .rpc();

    const userStakeData = await program.account.userStake.fetch(userStakePDA);
    const pool = await program.account.stakingPool.fetch(stakingPoolPDA);

    // Le montant total doit être STAKE_AMOUNT (moitié restante + moitié ajoutée)
    assert.equal(
      userStakeData.amount.toNumber(),
      STAKE_AMOUNT.toNumber(),
      "Le montant total staké doit être correct après second stake"
    );
    assert.equal(
      pool.totalStaked.toNumber(),
      STAKE_AMOUNT.toNumber()
    );

    console.log(
      `  Récompenses accumulées : ${userStakeData.rewardsEarned.toString()}`
    );
  });

  it("Claim des récompenses (test avec simulation de temps)", async () => {
    // Note : en environnement de test, peu de temps s'écoule, les récompenses
    // seront donc très faibles ou nulles selon le timing.
    // On vérifie que la transaction réussit si des récompenses existent,
    // ou qu'elle lève NoRewardsToClaim si aucune récompense n'est disponible.

    const userStakeBefore = await program.account.userStake.fetch(userStakePDA);
    const userRewardBefore = await getAccount(connection, userRewardAccount);

    const totalPending =
      userStakeBefore.rewardsEarned.toNumber();

    if (totalPending === 0) {
      // Pas encore de récompenses significatives — tester l'erreur
      try {
        await program.methods
          .claimRewards()
          .accounts({
            stakingPool: stakingPoolPDA,
            userStake: userStakePDA,
            rewardVault: rewardVaultPDA,
            userRewardAccount,
            owner: wallet.publicKey,
            tokenProgram: TOKEN_PROGRAM_ID,
          })
          .rpc();
        // Si ça passe, c'est que le timing a généré quelques récompenses
        const userRewardAfter = await getAccount(connection, userRewardAccount);
        console.log(
          `  Récompenses reçues : ${
            Number(userRewardAfter.amount) - Number(userRewardBefore.amount)
          } tokens`
        );
      } catch (err: any) {
        assert.include(
          err.message,
          "NoRewardsToClaim",
          "Doit lever NoRewardsToClaim quand il n'y a pas de récompenses"
        );
        console.log(
          "  NoRewardsToClaim correctement levée (aucun temps écoulé)"
        );
      }
    } else {
      await program.methods
        .claimRewards()
        .accounts({
          stakingPool: stakingPoolPDA,
          userStake: userStakePDA,
          rewardVault: rewardVaultPDA,
          userRewardAccount,
          owner: wallet.publicKey,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .rpc();

      const userRewardAfter = await getAccount(connection, userRewardAccount);
      const userStakeAfter = await program.account.userStake.fetch(userStakePDA);

      assert.isAbove(
        Number(userRewardAfter.amount),
        Number(userRewardBefore.amount),
        "Le solde de récompenses doit augmenter"
      );
      assert.equal(
        userStakeAfter.rewardsEarned.toNumber(),
        0,
        "Les récompenses doivent être remises à zéro après claim"
      );
      console.log(
        `  Récompenses réclamées : ${
          Number(userRewardAfter.amount) - Number(userRewardBefore.amount)
        } tokens`
      );
    }
  });

  it("Unstake total et vérification du pool", async () => {
    const userStakeData = await program.account.userStake.fetch(userStakePDA);
    const remainingAmount = userStakeData.amount;

    if (remainingAmount.toNumber() === 0) {
      console.log("  Aucun token staké, test ignoré");
      return;
    }

    await program.methods
      .unstake(remainingAmount)
      .accounts({
        stakingPool: stakingPoolPDA,
        userStake: userStakePDA,
        vault: vaultPDA,
        userTokenAccount: userStakeAccount,
        owner: wallet.publicKey,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: anchor.web3.SystemProgram.programId,
      })
      .rpc();

    const pool = await program.account.stakingPool.fetch(stakingPoolPDA);
    const userStakeAfter = await program.account.userStake.fetch(userStakePDA);

    assert.equal(
      pool.totalStaked.toNumber(),
      0,
      "Le total staké du pool doit être 0 après unstake total"
    );
    assert.equal(
      userStakeAfter.amount.toNumber(),
      0,
      "Le solde staké de l'utilisateur doit être 0"
    );

    console.log("  Unstake total réussi. Pool vide.");
  });
});
