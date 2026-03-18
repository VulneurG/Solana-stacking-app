import { useCallback, useEffect, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { Program, AnchorProvider, BN, web3 } from "@coral-xyz/anchor";
import {
  PublicKey,
  SystemProgram,
  SYSVAR_RENT_PUBKEY,
} from "@solana/web3.js";
import {
  TOKEN_PROGRAM_ID,
  getAssociatedTokenAddress,
  createAssociatedTokenAccountInstruction,
  getAccount,
} from "@solana/spl-token";
import stakingIdl from "../idl/staking.json";

// Adresse du programme — à remplacer par l'adresse réelle après déploiement
const PROGRAM_ID = new PublicKey("Stk1NGpRoGram111111111111111111111111111111");

export interface PoolInfo {
  authority: string;
  stakeMint: string;
  rewardMint: string;
  rewardRateBps: number;
  totalStaked: number;
}

export interface UserStakeInfo {
  amount: number;
  rewardsEarned: number;
  lastStakeTimestamp: number;
  pendingRewards: number;
}

export function useStaking(stakeMintAddress: string, rewardMintAddress: string) {
  const { connection } = useConnection();
  const wallet = useWallet();

  const [program, setProgram] = useState<Program | null>(null);
  const [poolInfo, setPoolInfo] = useState<PoolInfo | null>(null);
  const [userStakeInfo, setUserStakeInfo] = useState<UserStakeInfo | null>(null);
  const [userStakeBalance, setUserStakeBalance] = useState<number>(0);
  const [userRewardBalance, setUserRewardBalance] = useState<number>(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Initialiser le programme Anchor
  useEffect(() => {
    if (!wallet.connected || !wallet.publicKey) return;

    const provider = new AnchorProvider(connection, wallet as any, {
      commitment: "confirmed",
    });
    const prog = new Program(stakingIdl as any, PROGRAM_ID, provider);
    setProgram(prog);
  }, [connection, wallet.connected, wallet.publicKey]);

  // Dériver les PDAs
  const getPDAs = useCallback(
    (stakeMint: PublicKey) => {
      const [stakingPoolPDA] = PublicKey.findProgramAddressSync(
        [Buffer.from("staking_pool"), stakeMint.toBuffer()],
        PROGRAM_ID
      );
      const [vaultPDA] = PublicKey.findProgramAddressSync(
        [Buffer.from("vault"), stakeMint.toBuffer()],
        PROGRAM_ID
      );
      const [rewardVaultPDA] = PublicKey.findProgramAddressSync(
        [Buffer.from("reward_vault"), stakeMint.toBuffer()],
        PROGRAM_ID
      );
      return { stakingPoolPDA, vaultPDA, rewardVaultPDA };
    },
    []
  );

  const getUserStakePDA = useCallback(
    (stakingPoolPDA: PublicKey, owner: PublicKey) => {
      const [userStakePDA] = PublicKey.findProgramAddressSync(
        [
          Buffer.from("user_stake"),
          stakingPoolPDA.toBuffer(),
          owner.toBuffer(),
        ],
        PROGRAM_ID
      );
      return userStakePDA;
    },
    []
  );

  // Calculer les récompenses en attente (côté client)
  const calculatePendingRewards = (
    stakedAmount: number,
    rewardRateBps: number,
    lastTimestamp: number
  ): number => {
    const now = Math.floor(Date.now() / 1000);
    if (now <= lastTimestamp || stakedAmount === 0) return 0;
    const elapsed = now - lastTimestamp;
    const SECONDS_PER_YEAR = 365 * 24 * 60 * 60;
    return Math.floor(
      (stakedAmount * rewardRateBps * elapsed) / (10_000 * SECONDS_PER_YEAR)
    );
  };

  // Charger les informations du pool et de l'utilisateur
  const fetchData = useCallback(async () => {
    if (!program || !wallet.publicKey) return;

    try {
      setError(null);
      const stakeMint = new PublicKey(stakeMintAddress);
      const rewardMint = new PublicKey(rewardMintAddress);
      const { stakingPoolPDA, vaultPDA, rewardVaultPDA } = getPDAs(stakeMint);
      const userStakePDA = getUserStakePDA(stakingPoolPDA, wallet.publicKey);

      // Charger les infos du pool
      try {
        const poolData = await (program.account as any).stakingPool.fetch(
          stakingPoolPDA
        );
        setPoolInfo({
          authority: poolData.authority.toString(),
          stakeMint: poolData.stakeMint.toString(),
          rewardMint: poolData.rewardMint.toString(),
          rewardRateBps: poolData.rewardRateBps.toNumber(),
          totalStaked: poolData.totalStaked.toNumber(),
        });
      } catch {
        setPoolInfo(null);
      }

      // Charger les infos de l'utilisateur
      try {
        const userStakeData = await (program.account as any).userStake.fetch(
          userStakePDA
        );
        const poolData = await (program.account as any).stakingPool.fetch(
          stakingPoolPDA
        );
        const pending = calculatePendingRewards(
          userStakeData.amount.toNumber(),
          poolData.rewardRateBps.toNumber(),
          userStakeData.lastStakeTimestamp.toNumber()
        );
        setUserStakeInfo({
          amount: userStakeData.amount.toNumber(),
          rewardsEarned: userStakeData.rewardsEarned.toNumber(),
          lastStakeTimestamp: userStakeData.lastStakeTimestamp.toNumber(),
          pendingRewards: pending,
        });
      } catch {
        setUserStakeInfo(null);
      }

      // Solde token stake de l'utilisateur
      try {
        const ata = await getAssociatedTokenAddress(stakeMint, wallet.publicKey);
        const acc = await getAccount(connection, ata);
        setUserStakeBalance(Number(acc.amount));
      } catch {
        setUserStakeBalance(0);
      }

      // Solde token récompense de l'utilisateur
      try {
        const ata = await getAssociatedTokenAddress(rewardMint, wallet.publicKey);
        const acc = await getAccount(connection, ata);
        setUserRewardBalance(Number(acc.amount));
      } catch {
        setUserRewardBalance(0);
      }
    } catch (err: any) {
      setError(err.message);
    }
  }, [
    program,
    wallet.publicKey,
    stakeMintAddress,
    rewardMintAddress,
    connection,
    getPDAs,
    getUserStakePDA,
  ]);

  useEffect(() => {
    fetchData();
    // Rafraîchir toutes les 30 secondes
    const interval = setInterval(fetchData, 30_000);
    return () => clearInterval(interval);
  }, [fetchData]);

  // ─────────────────────────────────────────────────────────────────────────
  // Actions
  // ─────────────────────────────────────────────────────────────────────────

  const initializePool = useCallback(
    async (rewardRateBps: number) => {
      if (!program || !wallet.publicKey) return;
      setLoading(true);
      setError(null);
      try {
        const stakeMint = new PublicKey(stakeMintAddress);
        const rewardMint = new PublicKey(rewardMintAddress);
        const { stakingPoolPDA, vaultPDA, rewardVaultPDA } = getPDAs(stakeMint);

        await (program.methods as any)
          .initializePool(new BN(rewardRateBps))
          .accounts({
            stakingPool: stakingPoolPDA,
            stakeMint,
            rewardMint,
            vault: vaultPDA,
            rewardVault: rewardVaultPDA,
            authority: wallet.publicKey,
            tokenProgram: TOKEN_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
            rent: SYSVAR_RENT_PUBKEY,
          })
          .rpc();

        await fetchData();
      } catch (err: any) {
        setError(err.message);
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [program, wallet.publicKey, stakeMintAddress, rewardMintAddress, getPDAs, fetchData]
  );

  const stake = useCallback(
    async (amount: number) => {
      if (!program || !wallet.publicKey) return;
      setLoading(true);
      setError(null);
      try {
        const stakeMint = new PublicKey(stakeMintAddress);
        const { stakingPoolPDA, vaultPDA } = getPDAs(stakeMint);
        const userStakePDA = getUserStakePDA(stakingPoolPDA, wallet.publicKey);

        // Obtenir ou créer l'ATA de l'utilisateur pour le token stake
        const userTokenAccount = await getAssociatedTokenAddress(
          stakeMint,
          wallet.publicKey
        );

        // Vérifier si l'ATA existe, sinon la créer
        const tx = new web3.Transaction();
        try {
          await getAccount(connection, userTokenAccount);
        } catch {
          tx.add(
            createAssociatedTokenAccountInstruction(
              wallet.publicKey,
              userTokenAccount,
              wallet.publicKey,
              stakeMint
            )
          );
        }

        await (program.methods as any)
          .stake(new BN(amount))
          .accounts({
            stakingPool: stakingPoolPDA,
            userStake: userStakePDA,
            vault: vaultPDA,
            userTokenAccount,
            owner: wallet.publicKey,
            tokenProgram: TOKEN_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
            rent: SYSVAR_RENT_PUBKEY,
          })
          .preInstructions(tx.instructions)
          .rpc();

        await fetchData();
      } catch (err: any) {
        setError(err.message);
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [
      program,
      wallet.publicKey,
      stakeMintAddress,
      connection,
      getPDAs,
      getUserStakePDA,
      fetchData,
    ]
  );

  const unstake = useCallback(
    async (amount: number) => {
      if (!program || !wallet.publicKey) return;
      setLoading(true);
      setError(null);
      try {
        const stakeMint = new PublicKey(stakeMintAddress);
        const { stakingPoolPDA, vaultPDA } = getPDAs(stakeMint);
        const userStakePDA = getUserStakePDA(stakingPoolPDA, wallet.publicKey);

        const userTokenAccount = await getAssociatedTokenAddress(
          stakeMint,
          wallet.publicKey
        );

        await (program.methods as any)
          .unstake(new BN(amount))
          .accounts({
            stakingPool: stakingPoolPDA,
            userStake: userStakePDA,
            vault: vaultPDA,
            userTokenAccount,
            owner: wallet.publicKey,
            tokenProgram: TOKEN_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
          })
          .rpc();

        await fetchData();
      } catch (err: any) {
        setError(err.message);
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [
      program,
      wallet.publicKey,
      stakeMintAddress,
      connection,
      getPDAs,
      getUserStakePDA,
      fetchData,
    ]
  );

  const claimRewards = useCallback(async () => {
    if (!program || !wallet.publicKey) return;
    setLoading(true);
    setError(null);
    try {
      const stakeMint = new PublicKey(stakeMintAddress);
      const rewardMint = new PublicKey(rewardMintAddress);
      const { stakingPoolPDA, rewardVaultPDA } = getPDAs(stakeMint);
      const userStakePDA = getUserStakePDA(stakingPoolPDA, wallet.publicKey);

      const userRewardAccount = await getAssociatedTokenAddress(
        rewardMint,
        wallet.publicKey
      );

      // Créer l'ATA de récompense si elle n'existe pas
      const tx = new web3.Transaction();
      try {
        await getAccount(connection, userRewardAccount);
      } catch {
        tx.add(
          createAssociatedTokenAccountInstruction(
            wallet.publicKey,
            userRewardAccount,
            wallet.publicKey,
            rewardMint
          )
        );
      }

      await (program.methods as any)
        .claimRewards()
        .accounts({
          stakingPool: stakingPoolPDA,
          userStake: userStakePDA,
          rewardVault: rewardVaultPDA,
          userRewardAccount,
          owner: wallet.publicKey,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .preInstructions(tx.instructions)
        .rpc();

      await fetchData();
    } catch (err: any) {
      setError(err.message);
      throw err;
    } finally {
      setLoading(false);
    }
  }, [
    program,
    wallet.publicKey,
    stakeMintAddress,
    rewardMintAddress,
    connection,
    getPDAs,
    getUserStakePDA,
    fetchData,
  ]);

  return {
    poolInfo,
    userStakeInfo,
    userStakeBalance,
    userRewardBalance,
    loading,
    error,
    initializePool,
    stake,
    unstake,
    claimRewards,
    refreshData: fetchData,
  };
}
