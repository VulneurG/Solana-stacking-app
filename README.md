# Solana Staking App

Application de staking de tokens Solana basée sur le framework **Anchor**.

## Architecture

```
Solana-stacking-app/
├── programs/staking/src/lib.rs   # Smart contract Anchor (Rust)
├── tests/staking.ts              # Tests d'intégration TypeScript
├── app/                          # Frontend React
│   ├── src/
│   │   ├── App.tsx               # Configuration wallet + routing
│   │   ├── hooks/useStaking.ts   # Hook React pour interagir avec le programme
│   │   ├── components/StakingPanel.tsx  # Interface utilisateur
│   │   └── idl/staking.json      # IDL du programme (généré par anchor build)
├── Anchor.toml                   # Configuration Anchor
├── Cargo.toml                    # Workspace Rust
└── package.json                  # Dépendances TypeScript
```

## Fonctionnalités du Smart Contract

| Instruction       | Description                                              |
|-------------------|----------------------------------------------------------|
| `initialize_pool` | Crée le pool de staking avec taux de récompense en bps   |
| `stake`           | Dépose des tokens dans le vault du pool                  |
| `unstake`         | Retire des tokens du pool                                |
| `claim_rewards`   | Réclame les récompenses accumulées                       |
| `fund_rewards`    | Alimente le vault de récompenses (admin uniquement)      |

### Calcul des récompenses

Les récompenses sont linéaires et calculées selon la formule :

```
récompenses = montant_staké × taux_bps / 10_000 × secondes_écoulées / secondes_par_an
```

Exemple : 1000 tokens stakés à 10% APY pendant 1 an = 100 tokens de récompense.

## PDAs (Program Derived Addresses)

| Compte       | Seeds                                         |
|--------------|-----------------------------------------------|
| StakingPool  | `["staking_pool", stake_mint]`                |
| Vault        | `["vault", stake_mint]`                       |
| RewardVault  | `["reward_vault", stake_mint]`                |
| UserStake    | `["user_stake", staking_pool, owner]`         |

## Installation et déploiement

### Prérequis

- [Rust](https://rustup.rs/) 1.75+
- [Solana CLI](https://docs.solana.com/cli/install-solana-cli-tools) 1.18+
- [Anchor CLI](https://www.anchor-lang.com/docs/installation) 0.30+
- Node.js 18+

### 1. Installer les dépendances

```bash
# Dépendances TypeScript (tests + scripts)
yarn install

# Dépendances frontend
cd app && yarn install && cd ..
```

### 2. Configurer le wallet Solana

```bash
solana-keygen new -o ~/.config/solana/id.json
solana config set --url devnet
solana airdrop 2
```

### 3. Compiler le programme

```bash
anchor build
```

> L'IDL généré sera dans `target/idl/staking.json`. Copiez-le dans `app/src/idl/staking.json`.

### 4. Déployer sur devnet

```bash
anchor deploy
```

Notez l'adresse du programme affichée, puis mettez à jour :
- `declare_id!("...")` dans `programs/staking/src/lib.rs`
- `[programs.localnet]` dans `Anchor.toml`
- `PROGRAM_ID` dans `app/src/hooks/useStaking.ts`
- `metadata.address` dans `app/src/idl/staking.json`

### 5. Lancer les tests

```bash
anchor test
```

### 6. Lancer le frontend

```bash
cd app
cp .env.example .env
# Editez .env avec vos adresses de mint
yarn start
```

## Utilisation

1. **Connectez votre wallet** (Phantom ou Solflare) via le bouton en haut à droite
2. Si vous êtes l'administrateur, **initialisez le pool** avec le taux de récompense souhaité
3. **Alimentez le vault de récompenses** via la fonction `fund_rewards`
4. **Stakez vos tokens** en entrant un montant et en cliquant "Staker"
5. Les récompenses s'accumulent en temps réel
6. **Réclamez vos récompenses** quand vous le souhaitez
7. **Unstakez** à tout moment sans frais de sortie

## Sécurité

- Tous les vaults sont contrôlés par des PDAs — aucune clé privée n'y a accès
- Vérifications d'autorisation sur toutes les instructions sensibles
- Arithmétique saturée/vérifiée pour éviter les overflows
- Contraintes de compte explicites sur chaque mint et propriétaire
