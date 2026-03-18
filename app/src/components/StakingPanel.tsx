import React, { useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { useStaking, PoolInfo, UserStakeInfo } from "../hooks/useStaking";

// ─────────────────────────────────────────────────────────────────────────────
// Styles inline (pas de dépendance CSS externe)
// ─────────────────────────────────────────────────────────────────────────────
const styles: Record<string, React.CSSProperties> = {
  container: {
    maxWidth: 600,
    margin: "0 auto",
    padding: "24px 16px",
  },
  card: {
    background: "#1a1a2e",
    borderRadius: 16,
    padding: 24,
    marginBottom: 20,
    border: "1px solid #2d2d4e",
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: 700,
    color: "#9945FF",
    marginBottom: 16,
    display: "flex",
    alignItems: "center",
    gap: 8,
  },
  row: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    paddingBottom: 8,
    borderBottom: "1px solid #2d2d4e",
    marginBottom: 8,
  },
  label: { color: "#a0a0c0", fontSize: 14 },
  value: { color: "#fffffe", fontWeight: 600, fontSize: 14 },
  inputGroup: { marginBottom: 16 },
  inputLabel: { color: "#a0a0c0", fontSize: 13, marginBottom: 6, display: "block" },
  input: {
    width: "100%",
    background: "#0f0e17",
    border: "1px solid #2d2d4e",
    borderRadius: 8,
    padding: "10px 14px",
    color: "#fffffe",
    fontSize: 14,
    outline: "none",
  },
  button: {
    width: "100%",
    padding: "12px 0",
    borderRadius: 10,
    border: "none",
    cursor: "pointer",
    fontWeight: 700,
    fontSize: 15,
    transition: "opacity 0.2s",
  },
  primaryButton: {
    background: "linear-gradient(135deg, #9945FF, #14F195)",
    color: "#fff",
  },
  secondaryButton: {
    background: "#2d2d4e",
    color: "#fffffe",
  },
  dangerButton: {
    background: "linear-gradient(135deg, #FF4560, #FF8F00)",
    color: "#fff",
  },
  disabledButton: {
    opacity: 0.5,
    cursor: "not-allowed",
  },
  error: {
    background: "#3d0000",
    border: "1px solid #FF4560",
    borderRadius: 8,
    padding: "10px 14px",
    color: "#FF4560",
    fontSize: 13,
    marginBottom: 16,
  },
  success: {
    background: "#003d1e",
    border: "1px solid #14F195",
    borderRadius: 8,
    padding: "10px 14px",
    color: "#14F195",
    fontSize: 13,
    marginBottom: 16,
  },
  grid2: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gap: 12,
  },
  rewardHighlight: {
    background: "linear-gradient(135deg, #9945FF22, #14F19522)",
    border: "1px solid #14F19544",
    borderRadius: 10,
    padding: 16,
    textAlign: "center" as const,
    marginBottom: 16,
  },
  rewardAmount: {
    fontSize: 28,
    fontWeight: 800,
    color: "#14F195",
  },
  rewardLabel: {
    fontSize: 12,
    color: "#a0a0c0",
    marginTop: 4,
  },
  badge: {
    display: "inline-block",
    background: "#9945FF33",
    color: "#9945FF",
    borderRadius: 6,
    padding: "2px 8px",
    fontSize: 12,
    fontWeight: 600,
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// Composant principal
// ─────────────────────────────────────────────────────────────────────────────

interface StakingPanelProps {
  stakeMintAddress: string;
  rewardMintAddress: string;
  tokenDecimals?: number;
}

export default function StakingPanel({
  stakeMintAddress,
  rewardMintAddress,
  tokenDecimals = 6,
}: StakingPanelProps) {
  const wallet = useWallet();
  const {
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
    refreshData,
  } = useStaking(stakeMintAddress, rewardMintAddress);

  const [stakeAmount, setStakeAmount] = useState("");
  const [unstakeAmount, setUnstakeAmount] = useState("");
  const [initRateBps, setInitRateBps] = useState("1000");
  const [successMsg, setSuccessMsg] = useState("");

  const decimalsMultiplier = Math.pow(10, tokenDecimals);

  const formatAmount = (raw: number) =>
    (raw / decimalsMultiplier).toLocaleString("fr-FR", {
      maximumFractionDigits: tokenDecimals,
    });

  const parseAmount = (val: string): number =>
    Math.floor(parseFloat(val) * decimalsMultiplier);

  const handleSuccess = (msg: string) => {
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(""), 4000);
  };

  const handleStake = async () => {
    if (!stakeAmount) return;
    try {
      await stake(parseAmount(stakeAmount));
      setStakeAmount("");
      handleSuccess(`Stake de ${stakeAmount} tokens réussi !`);
    } catch {}
  };

  const handleUnstake = async () => {
    if (!unstakeAmount) return;
    try {
      await unstake(parseAmount(unstakeAmount));
      setUnstakeAmount("");
      handleSuccess(`Unstake de ${unstakeAmount} tokens réussi !`);
    } catch {}
  };

  const handleClaimRewards = async () => {
    try {
      await claimRewards();
      handleSuccess("Récompenses réclamées avec succès !");
    } catch {}
  };

  const handleInitPool = async () => {
    try {
      await initializePool(parseInt(initRateBps, 10));
      handleSuccess("Pool initialisé avec succès !");
    } catch {}
  };

  const totalPendingRewards =
    (userStakeInfo?.rewardsEarned ?? 0) + (userStakeInfo?.pendingRewards ?? 0);

  if (!wallet.connected) {
    return (
      <div style={styles.container}>
        <div style={{ ...styles.card, textAlign: "center", padding: "40px 24px" }}>
          <div style={{ fontSize: 48, marginBottom: 16 }}>🔒</div>
          <div style={{ color: "#a0a0c0", fontSize: 16 }}>
            Connectez votre wallet pour accéder au staking
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={styles.container}>
      {/* Messages feedback */}
      {error && <div style={styles.error}>❌ {error}</div>}
      {successMsg && <div style={styles.success}>✅ {successMsg}</div>}

      {/* ── Infos du Pool ── */}
      <div style={styles.card}>
        <div style={styles.cardTitle}>
          📊 Informations du Pool
          <button
            onClick={refreshData}
            style={{
              marginLeft: "auto",
              background: "transparent",
              border: "none",
              color: "#9945FF",
              cursor: "pointer",
              fontSize: 18,
            }}
            title="Rafraîchir"
          >
            ↻
          </button>
        </div>
        {poolInfo ? (
          <>
            <div style={styles.row}>
              <span style={styles.label}>Taux de récompense</span>
              <span style={styles.value}>
                {(poolInfo.rewardRateBps / 100).toFixed(2)}% / an
                <span style={{ ...styles.badge, marginLeft: 8 }}>
                  {poolInfo.rewardRateBps} bps
                </span>
              </span>
            </div>
            <div style={styles.row}>
              <span style={styles.label}>Total staké dans le pool</span>
              <span style={styles.value}>{formatAmount(poolInfo.totalStaked)} tokens</span>
            </div>
            <div style={styles.row}>
              <span style={styles.label}>Autorité du pool</span>
              <span style={{ ...styles.value, fontSize: 11, fontFamily: "monospace" }}>
                {poolInfo.authority.slice(0, 8)}…{poolInfo.authority.slice(-8)}
              </span>
            </div>
          </>
        ) : (
          <div style={{ color: "#a0a0c0", fontSize: 14, marginBottom: 16 }}>
            Aucun pool trouvé. Initialisez-en un ci-dessous.
          </div>
        )}

        {/* Initialisation du pool (admin) */}
        {!poolInfo && (
          <div style={{ marginTop: 16 }}>
            <div style={styles.inputGroup}>
              <label style={styles.inputLabel}>
                Taux de récompense (bps) — 1000 = 10% par an
              </label>
              <input
                style={styles.input}
                type="number"
                value={initRateBps}
                onChange={(e) => setInitRateBps(e.target.value)}
                placeholder="1000"
              />
            </div>
            <button
              style={{
                ...styles.button,
                ...styles.primaryButton,
                ...(loading ? styles.disabledButton : {}),
              }}
              onClick={handleInitPool}
              disabled={loading}
            >
              {loading ? "Transaction en cours…" : "Initialiser le pool"}
            </button>
          </div>
        )}
      </div>

      {/* ── Mes Tokens ── */}
      <div style={styles.card}>
        <div style={styles.cardTitle}>💰 Mes Tokens</div>
        <div style={styles.grid2}>
          <div style={{ background: "#0f0e17", borderRadius: 10, padding: 16 }}>
            <div style={{ color: "#a0a0c0", fontSize: 12, marginBottom: 4 }}>
              Disponible à staker
            </div>
            <div style={{ color: "#fffffe", fontWeight: 700, fontSize: 20 }}>
              {formatAmount(userStakeBalance)}
            </div>
            <div style={{ color: "#9945FF", fontSize: 11, marginTop: 2 }}>
              STAKE TOKEN
            </div>
          </div>
          <div style={{ background: "#0f0e17", borderRadius: 10, padding: 16 }}>
            <div style={{ color: "#a0a0c0", fontSize: 12, marginBottom: 4 }}>
              Récompenses reçues
            </div>
            <div style={{ color: "#fffffe", fontWeight: 700, fontSize: 20 }}>
              {formatAmount(userRewardBalance)}
            </div>
            <div style={{ color: "#14F195", fontSize: 11, marginTop: 2 }}>
              REWARD TOKEN
            </div>
          </div>
        </div>
      </div>

      {/* ── Mon Staking ── */}
      {poolInfo && (
        <div style={styles.card}>
          <div style={styles.cardTitle}>🔒 Mon Staking</div>

          <div style={styles.row}>
            <span style={styles.label}>Tokens stakés</span>
            <span style={styles.value}>
              {formatAmount(userStakeInfo?.amount ?? 0)} tokens
            </span>
          </div>

          {/* Récompenses en attente */}
          <div style={styles.rewardHighlight}>
            <div style={styles.rewardAmount}>
              {formatAmount(totalPendingRewards)}
            </div>
            <div style={styles.rewardLabel}>Récompenses disponibles à réclamer</div>
          </div>

          {/* Bouton claim */}
          <button
            style={{
              ...styles.button,
              ...styles.primaryButton,
              marginBottom: 16,
              ...(loading || totalPendingRewards === 0 ? styles.disabledButton : {}),
            }}
            onClick={handleClaimRewards}
            disabled={loading || totalPendingRewards === 0}
          >
            {loading ? "Transaction en cours…" : "Réclamer les récompenses"}
          </button>

          {/* Stake */}
          <div style={styles.inputGroup}>
            <label style={styles.inputLabel}>Montant à staker</label>
            <input
              style={styles.input}
              type="number"
              value={stakeAmount}
              onChange={(e) => setStakeAmount(e.target.value)}
              placeholder="0.000000"
              min="0"
            />
          </div>
          <button
            style={{
              ...styles.button,
              ...styles.secondaryButton,
              marginBottom: 16,
              ...(loading || !stakeAmount ? styles.disabledButton : {}),
            }}
            onClick={handleStake}
            disabled={loading || !stakeAmount}
          >
            {loading ? "Transaction en cours…" : "⬆ Staker"}
          </button>

          {/* Unstake */}
          <div style={styles.inputGroup}>
            <label style={styles.inputLabel}>Montant à unstaker</label>
            <input
              style={styles.input}
              type="number"
              value={unstakeAmount}
              onChange={(e) => setUnstakeAmount(e.target.value)}
              placeholder="0.000000"
              min="0"
              max={formatAmount(userStakeInfo?.amount ?? 0)}
            />
          </div>
          <button
            style={{
              ...styles.button,
              ...styles.dangerButton,
              ...(loading || !unstakeAmount ? styles.disabledButton : {}),
            }}
            onClick={handleUnstake}
            disabled={loading || !unstakeAmount}
          >
            {loading ? "Transaction en cours…" : "⬇ Unstaker"}
          </button>
        </div>
      )}
    </div>
  );
}
