use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, Transfer};

declare_id!("Stk1NGpRoGram111111111111111111111111111111");

/// Taux de récompense annuel par défaut : 10% (en basis points)
const DEFAULT_REWARD_RATE_BPS: u64 = 1000;
/// Nombre de secondes dans une année
const SECONDS_PER_YEAR: u64 = 365 * 24 * 60 * 60;

#[program]
pub mod staking {
    use super::*;

    /// Initialise le pool de staking.
    /// - `reward_rate_bps` : taux de récompense annuel en basis points (ex: 1000 = 10%)
    pub fn initialize_pool(
        ctx: Context<InitializePool>,
        reward_rate_bps: u64,
    ) -> Result<()> {
        let pool = &mut ctx.accounts.staking_pool;
        pool.authority = ctx.accounts.authority.key();
        pool.stake_mint = ctx.accounts.stake_mint.key();
        pool.reward_mint = ctx.accounts.reward_mint.key();
        pool.vault = ctx.accounts.vault.key();
        pool.reward_vault = ctx.accounts.reward_vault.key();
        pool.reward_rate_bps = if reward_rate_bps == 0 {
            DEFAULT_REWARD_RATE_BPS
        } else {
            reward_rate_bps
        };
        pool.total_staked = 0;
        pool.bump = ctx.bumps.staking_pool;

        msg!(
            "Pool initialisé — taux de récompense : {} bps/an",
            pool.reward_rate_bps
        );
        Ok(())
    }

    /// Stake des tokens dans le pool.
    /// - `amount` : quantité de tokens à staker (en lamports du token)
    pub fn stake(ctx: Context<Stake>, amount: u64) -> Result<()> {
        require!(amount > 0, StakingError::ZeroAmount);

        let user_stake = &mut ctx.accounts.user_stake;
        let pool = &mut ctx.accounts.staking_pool;
        let clock = Clock::get()?;

        // Si l'utilisateur a déjà staké, accumuler les récompenses en attente
        if user_stake.amount > 0 {
            let pending = calculate_rewards(
                user_stake.amount,
                pool.reward_rate_bps,
                clock.unix_timestamp as u64,
                user_stake.last_stake_timestamp,
            );
            user_stake.rewards_earned = user_stake
                .rewards_earned
                .checked_add(pending)
                .ok_or(StakingError::ArithmeticOverflow)?;
        } else {
            // Première mise : initialiser les champs
            user_stake.owner = ctx.accounts.owner.key();
            user_stake.pool = pool.key();
            user_stake.bump = ctx.bumps.user_stake;
        }

        // Transfert des tokens de l'utilisateur vers le vault
        let cpi_ctx = CpiContext::new(
            ctx.accounts.token_program.to_account_info(),
            Transfer {
                from: ctx.accounts.user_token_account.to_account_info(),
                to: ctx.accounts.vault.to_account_info(),
                authority: ctx.accounts.owner.to_account_info(),
            },
        );
        token::transfer(cpi_ctx, amount)?;

        user_stake.amount = user_stake
            .amount
            .checked_add(amount)
            .ok_or(StakingError::ArithmeticOverflow)?;
        user_stake.last_stake_timestamp = clock.unix_timestamp as u64;

        pool.total_staked = pool
            .total_staked
            .checked_add(amount)
            .ok_or(StakingError::ArithmeticOverflow)?;

        msg!(
            "Stake de {} tokens. Total staké par l'utilisateur : {}",
            amount,
            user_stake.amount
        );
        Ok(())
    }

    /// Unstake une partie ou la totalité des tokens stakés.
    /// - `amount` : quantité à retirer
    pub fn unstake(ctx: Context<Unstake>, amount: u64) -> Result<()> {
        require!(amount > 0, StakingError::ZeroAmount);

        let user_stake = &mut ctx.accounts.user_stake;
        let pool = &mut ctx.accounts.staking_pool;
        let clock = Clock::get()?;

        require!(user_stake.amount >= amount, StakingError::InsufficientStake);

        // Accumuler les récompenses avant le retrait
        let pending = calculate_rewards(
            user_stake.amount,
            pool.reward_rate_bps,
            clock.unix_timestamp as u64,
            user_stake.last_stake_timestamp,
        );
        user_stake.rewards_earned = user_stake
            .rewards_earned
            .checked_add(pending)
            .ok_or(StakingError::ArithmeticOverflow)?;

        // Transfert depuis le vault vers l'utilisateur (signé par le PDA du pool)
        let pool_key = pool.key();
        let seeds = &[b"staking_pool", pool_key.as_ref(), &[pool.bump]];

        // Re-derive les seeds correctement
        let authority_seeds = &[
            b"staking_pool".as_ref(),
            ctx.accounts.staking_pool.stake_mint.as_ref(),
            &[pool.bump],
        ];
        let signer_seeds = &[&authority_seeds[..]];

        let cpi_ctx = CpiContext::new_with_signer(
            ctx.accounts.token_program.to_account_info(),
            Transfer {
                from: ctx.accounts.vault.to_account_info(),
                to: ctx.accounts.user_token_account.to_account_info(),
                authority: ctx.accounts.staking_pool.to_account_info(),
            },
            signer_seeds,
        );
        token::transfer(cpi_ctx, amount)?;

        user_stake.amount = user_stake
            .amount
            .checked_sub(amount)
            .ok_or(StakingError::ArithmeticOverflow)?;
        user_stake.last_stake_timestamp = clock.unix_timestamp as u64;

        pool.total_staked = pool
            .total_staked
            .checked_sub(amount)
            .ok_or(StakingError::ArithmeticOverflow)?;

        msg!(
            "Unstake de {} tokens. Restant staké : {}",
            amount,
            user_stake.amount
        );
        let _ = seeds; // suppress unused warning
        Ok(())
    }

    /// Réclame les récompenses accumulées.
    pub fn claim_rewards(ctx: Context<ClaimRewards>) -> Result<()> {
        let user_stake = &mut ctx.accounts.user_stake;
        let pool = &ctx.accounts.staking_pool;
        let clock = Clock::get()?;

        // Calculer les nouvelles récompenses depuis le dernier claim
        let pending = calculate_rewards(
            user_stake.amount,
            pool.reward_rate_bps,
            clock.unix_timestamp as u64,
            user_stake.last_stake_timestamp,
        );
        let total_rewards = user_stake
            .rewards_earned
            .checked_add(pending)
            .ok_or(StakingError::ArithmeticOverflow)?;

        require!(total_rewards > 0, StakingError::NoRewardsToClaim);

        // Vérifier que le reward vault a suffisamment de fonds
        require!(
            ctx.accounts.reward_vault.amount >= total_rewards,
            StakingError::InsufficientRewardFunds
        );

        // Seeds pour signer le CPI depuis le PDA du pool
        let authority_seeds = &[
            b"staking_pool".as_ref(),
            ctx.accounts.staking_pool.stake_mint.as_ref(),
            &[pool.bump],
        ];
        let signer_seeds = &[&authority_seeds[..]];

        let cpi_ctx = CpiContext::new_with_signer(
            ctx.accounts.token_program.to_account_info(),
            Transfer {
                from: ctx.accounts.reward_vault.to_account_info(),
                to: ctx.accounts.user_reward_account.to_account_info(),
                authority: ctx.accounts.staking_pool.to_account_info(),
            },
            signer_seeds,
        );
        token::transfer(cpi_ctx, total_rewards)?;

        user_stake.rewards_earned = 0;
        user_stake.last_stake_timestamp = clock.unix_timestamp as u64;

        msg!("Récompenses réclamées : {} tokens", total_rewards);
        Ok(())
    }

    /// Dépose des tokens de récompense dans le reward vault (uniquement l'autorité du pool).
    pub fn fund_rewards(ctx: Context<FundRewards>, amount: u64) -> Result<()> {
        require!(amount > 0, StakingError::ZeroAmount);

        let cpi_ctx = CpiContext::new(
            ctx.accounts.token_program.to_account_info(),
            Transfer {
                from: ctx.accounts.authority_reward_account.to_account_info(),
                to: ctx.accounts.reward_vault.to_account_info(),
                authority: ctx.accounts.authority.to_account_info(),
            },
        );
        token::transfer(cpi_ctx, amount)?;

        msg!("Reward vault alimenté avec {} tokens", amount);
        Ok(())
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// Calcul des récompenses
// ─────────────────────────────────────────────────────────────────────────────

/// Calcule les récompenses linéaires accumulées sur la période écoulée.
/// Formule : amount * rate_bps / 10000 * elapsed_seconds / SECONDS_PER_YEAR
fn calculate_rewards(
    staked_amount: u64,
    reward_rate_bps: u64,
    current_time: u64,
    last_time: u64,
) -> u64 {
    if current_time <= last_time || staked_amount == 0 {
        return 0;
    }
    let elapsed = current_time - last_time;
    // Utiliser u128 pour éviter les overflows intermédiaires
    let rewards = (staked_amount as u128)
        .saturating_mul(reward_rate_bps as u128)
        .saturating_mul(elapsed as u128)
        / (10_000u128 * SECONDS_PER_YEAR as u128);
    rewards as u64
}

// ─────────────────────────────────────────────────────────────────────────────
// Comptes (Account Contexts)
// ─────────────────────────────────────────────────────────────────────────────

#[derive(Accounts)]
pub struct InitializePool<'info> {
    #[account(
        init,
        payer = authority,
        space = StakingPool::LEN,
        seeds = [b"staking_pool", stake_mint.key().as_ref()],
        bump
    )]
    pub staking_pool: Account<'info, StakingPool>,

    /// Mint du token qu'on stake
    pub stake_mint: Account<'info, Mint>,
    /// Mint du token de récompense
    pub reward_mint: Account<'info, Mint>,

    /// Vault qui détient les tokens stakés (PDA du pool comme authority)
    #[account(
        init,
        payer = authority,
        token::mint = stake_mint,
        token::authority = staking_pool,
        seeds = [b"vault", stake_mint.key().as_ref()],
        bump
    )]
    pub vault: Account<'info, TokenAccount>,

    /// Vault qui détient les tokens de récompense
    #[account(
        init,
        payer = authority,
        token::mint = reward_mint,
        token::authority = staking_pool,
        seeds = [b"reward_vault", stake_mint.key().as_ref()],
        bump
    )]
    pub reward_vault: Account<'info, TokenAccount>,

    #[account(mut)]
    pub authority: Signer<'info>,

    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
    pub rent: Sysvar<'info, Rent>,
}

#[derive(Accounts)]
pub struct Stake<'info> {
    #[account(
        mut,
        seeds = [b"staking_pool", staking_pool.stake_mint.as_ref()],
        bump = staking_pool.bump
    )]
    pub staking_pool: Account<'info, StakingPool>,

    #[account(
        init_if_needed,
        payer = owner,
        space = UserStake::LEN,
        seeds = [b"user_stake", staking_pool.key().as_ref(), owner.key().as_ref()],
        bump
    )]
    pub user_stake: Account<'info, UserStake>,

    /// Vault du pool (reçoit les tokens)
    #[account(
        mut,
        seeds = [b"vault", staking_pool.stake_mint.as_ref()],
        bump
    )]
    pub vault: Account<'info, TokenAccount>,

    /// Compte token de l'utilisateur (source)
    #[account(
        mut,
        constraint = user_token_account.mint == staking_pool.stake_mint @ StakingError::InvalidMint,
        constraint = user_token_account.owner == owner.key() @ StakingError::InvalidOwner
    )]
    pub user_token_account: Account<'info, TokenAccount>,

    #[account(mut)]
    pub owner: Signer<'info>,

    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
    pub rent: Sysvar<'info, Rent>,
}

#[derive(Accounts)]
pub struct Unstake<'info> {
    #[account(
        mut,
        seeds = [b"staking_pool", staking_pool.stake_mint.as_ref()],
        bump = staking_pool.bump
    )]
    pub staking_pool: Account<'info, StakingPool>,

    #[account(
        mut,
        seeds = [b"user_stake", staking_pool.key().as_ref(), owner.key().as_ref()],
        bump = user_stake.bump,
        constraint = user_stake.owner == owner.key() @ StakingError::InvalidOwner
    )]
    pub user_stake: Account<'info, UserStake>,

    #[account(
        mut,
        seeds = [b"vault", staking_pool.stake_mint.as_ref()],
        bump
    )]
    pub vault: Account<'info, TokenAccount>,

    #[account(
        mut,
        constraint = user_token_account.mint == staking_pool.stake_mint @ StakingError::InvalidMint,
        constraint = user_token_account.owner == owner.key() @ StakingError::InvalidOwner
    )]
    pub user_token_account: Account<'info, TokenAccount>,

    #[account(mut)]
    pub owner: Signer<'info>,

    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct ClaimRewards<'info> {
    #[account(
        seeds = [b"staking_pool", staking_pool.stake_mint.as_ref()],
        bump = staking_pool.bump
    )]
    pub staking_pool: Account<'info, StakingPool>,

    #[account(
        mut,
        seeds = [b"user_stake", staking_pool.key().as_ref(), owner.key().as_ref()],
        bump = user_stake.bump,
        constraint = user_stake.owner == owner.key() @ StakingError::InvalidOwner
    )]
    pub user_stake: Account<'info, UserStake>,

    #[account(
        mut,
        seeds = [b"reward_vault", staking_pool.stake_mint.as_ref()],
        bump
    )]
    pub reward_vault: Account<'info, TokenAccount>,

    #[account(
        mut,
        constraint = user_reward_account.mint == staking_pool.reward_mint @ StakingError::InvalidMint,
        constraint = user_reward_account.owner == owner.key() @ StakingError::InvalidOwner
    )]
    pub user_reward_account: Account<'info, TokenAccount>,

    #[account(mut)]
    pub owner: Signer<'info>,

    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct FundRewards<'info> {
    #[account(
        seeds = [b"staking_pool", staking_pool.stake_mint.as_ref()],
        bump = staking_pool.bump,
        constraint = staking_pool.authority == authority.key() @ StakingError::Unauthorized
    )]
    pub staking_pool: Account<'info, StakingPool>,

    #[account(
        mut,
        seeds = [b"reward_vault", staking_pool.stake_mint.as_ref()],
        bump
    )]
    pub reward_vault: Account<'info, TokenAccount>,

    #[account(
        mut,
        constraint = authority_reward_account.mint == staking_pool.reward_mint @ StakingError::InvalidMint,
        constraint = authority_reward_account.owner == authority.key() @ StakingError::InvalidOwner
    )]
    pub authority_reward_account: Account<'info, TokenAccount>,

    pub authority: Signer<'info>,
    pub token_program: Program<'info, Token>,
}

// ─────────────────────────────────────────────────────────────────────────────
// Structures de données (Account states)
// ─────────────────────────────────────────────────────────────────────────────

#[account]
#[derive(Default)]
pub struct StakingPool {
    /// Autorité du pool (administrateur)
    pub authority: Pubkey,       // 32
    /// Mint du token à staker
    pub stake_mint: Pubkey,      // 32
    /// Mint du token de récompense
    pub reward_mint: Pubkey,     // 32
    /// Vault des tokens stakés
    pub vault: Pubkey,           // 32
    /// Vault des tokens de récompense
    pub reward_vault: Pubkey,    // 32
    /// Taux de récompense en basis points par an (1 bps = 0.01%)
    pub reward_rate_bps: u64,    // 8
    /// Total des tokens actuellement stakés dans le pool
    pub total_staked: u64,       // 8
    /// Bump du PDA
    pub bump: u8,                // 1
}

impl StakingPool {
    /// Espace requis : 8 (discriminator) + 32*5 + 8*2 + 1 + padding
    pub const LEN: usize = 8 + 32 * 5 + 8 * 2 + 1 + 64;
}

#[account]
#[derive(Default)]
pub struct UserStake {
    /// Propriétaire du compte
    pub owner: Pubkey,                   // 32
    /// Pool associé
    pub pool: Pubkey,                    // 32
    /// Montant actuellement staké
    pub amount: u64,                     // 8
    /// Récompenses accumulées non réclamées
    pub rewards_earned: u64,             // 8
    /// Timestamp du dernier stake/unstake/claim
    pub last_stake_timestamp: u64,       // 8
    /// Bump du PDA
    pub bump: u8,                        // 1
}

impl UserStake {
    pub const LEN: usize = 8 + 32 * 2 + 8 * 3 + 1 + 64;
}

// ─────────────────────────────────────────────────────────────────────────────
// Erreurs
// ─────────────────────────────────────────────────────────────────────────────

#[error_code]
pub enum StakingError {
    #[msg("Le montant doit être supérieur à zéro")]
    ZeroAmount,
    #[msg("Solde staké insuffisant")]
    InsufficientStake,
    #[msg("Aucune récompense à réclamer")]
    NoRewardsToClaim,
    #[msg("Fonds de récompense insuffisants dans le vault")]
    InsufficientRewardFunds,
    #[msg("Mint du token invalide")]
    InvalidMint,
    #[msg("Propriétaire du compte invalide")]
    InvalidOwner,
    #[msg("Non autorisé")]
    Unauthorized,
    #[msg("Dépassement arithmétique")]
    ArithmeticOverflow,
}
