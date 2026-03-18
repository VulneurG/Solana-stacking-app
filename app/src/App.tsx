import React, { FC, useMemo } from "react";
import {
  ConnectionProvider,
  WalletProvider,
} from "@solana/wallet-adapter-react";
import { WalletAdapterNetwork } from "@solana/wallet-adapter-base";
import { PhantomWalletAdapter } from "@solana/wallet-adapter-phantom";
import { SolflareWalletAdapter } from "@solana/wallet-adapter-solflare";
import {
  WalletModalProvider,
  WalletMultiButton,
} from "@solana/wallet-adapter-react-ui";
import { clusterApiUrl } from "@solana/web3.js";
import StakingPanel from "./components/StakingPanel";

// Import des styles du wallet adapter
import "@solana/wallet-adapter-react-ui/styles.css";

// ─────────────────────────────────────────────────────────────────────────────
// Configuration — remplacez ces adresses par celles de vos tokens réels
// ─────────────────────────────────────────────────────────────────────────────

// Adresses à remplacer après déploiement du token sur devnet/mainnet
const STAKE_MINT_ADDRESS =
  process.env.REACT_APP_STAKE_MINT ?? "So11111111111111111111111111111111111111112"; // wSOL par défaut
const REWARD_MINT_ADDRESS =
  process.env.REACT_APP_REWARD_MINT ?? "So11111111111111111111111111111111111111112";

// ─────────────────────────────────────────────────────────────────────────────
// Styles
// ─────────────────────────────────────────────────────────────────────────────

const appStyles: React.CSSProperties = {
  minHeight: "100vh",
  background: "linear-gradient(135deg, #0f0e17 0%, #1a0a2e 50%, #0f0e17 100%)",
  color: "#fffffe",
};

const headerStyles: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  padding: "16px 24px",
  borderBottom: "1px solid #2d2d4e",
  background: "#1a1a2e",
};

const logoStyles: React.CSSProperties = {
  fontSize: 22,
  fontWeight: 800,
  background: "linear-gradient(135deg, #9945FF, #14F195)",
  WebkitBackgroundClip: "text",
  WebkitTextFillColor: "transparent",
};

const mainStyles: React.CSSProperties = {
  maxWidth: 700,
  margin: "32px auto",
  padding: "0 16px",
};

const heroStyles: React.CSSProperties = {
  textAlign: "center",
  marginBottom: 32,
};

const heroTitleStyles: React.CSSProperties = {
  fontSize: 36,
  fontWeight: 900,
  marginBottom: 8,
  background: "linear-gradient(135deg, #9945FF, #14F195)",
  WebkitBackgroundClip: "text",
  WebkitTextFillColor: "transparent",
};

const heroSubtitleStyles: React.CSSProperties = {
  color: "#a0a0c0",
  fontSize: 16,
};

const statsStyles: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(3, 1fr)",
  gap: 16,
  marginBottom: 32,
};

const statCardStyles: React.CSSProperties = {
  background: "#1a1a2e",
  border: "1px solid #2d2d4e",
  borderRadius: 12,
  padding: 20,
  textAlign: "center",
};

// ─────────────────────────────────────────────────────────────────────────────
// Composant App
// ─────────────────────────────────────────────────────────────────────────────

const AppContent: FC = () => {
  return (
    <div style={appStyles}>
      {/* Header */}
      <header style={headerStyles}>
        <div style={logoStyles}>⬡ Solana Staking</div>
        <WalletMultiButton />
      </header>

      {/* Main */}
      <main style={mainStyles}>
        {/* Hero */}
        <div style={heroStyles}>
          <h1 style={heroTitleStyles}>Stakez vos tokens Solana</h1>
          <p style={heroSubtitleStyles}>
            Obtenez des récompenses en stakant vos tokens dans le pool sécurisé Anchor
          </p>
        </div>

        {/* Stats rapides */}
        <div style={statsStyles}>
          <div style={statCardStyles}>
            <div style={{ fontSize: 28, marginBottom: 4 }}>🔒</div>
            <div style={{ fontWeight: 700, fontSize: 18, color: "#9945FF" }}>
              Staking sécurisé
            </div>
            <div style={{ color: "#a0a0c0", fontSize: 12, marginTop: 4 }}>
              Smart contract Anchor auditable
            </div>
          </div>
          <div style={statCardStyles}>
            <div style={{ fontSize: 28, marginBottom: 4 }}>📈</div>
            <div style={{ fontWeight: 700, fontSize: 18, color: "#14F195" }}>
              10% APY
            </div>
            <div style={{ color: "#a0a0c0", fontSize: 12, marginTop: 4 }}>
              Récompenses linéaires continues
            </div>
          </div>
          <div style={statCardStyles}>
            <div style={{ fontSize: 28, marginBottom: 4 }}>⚡</div>
            <div style={{ fontWeight: 700, fontSize: 18, color: "#fffffe" }}>
              Instantané
            </div>
            <div style={{ color: "#a0a0c0", fontSize: 12, marginTop: 4 }}>
              Stake/unstake sans délai de blocage
            </div>
          </div>
        </div>

        {/* Panel de staking */}
        <StakingPanel
          stakeMintAddress={STAKE_MINT_ADDRESS}
          rewardMintAddress={REWARD_MINT_ADDRESS}
          tokenDecimals={6}
        />

        {/* Footer info */}
        <div
          style={{
            textAlign: "center",
            color: "#555",
            fontSize: 12,
            padding: "24px 0",
          }}
        >
          Réseau : {process.env.REACT_APP_NETWORK ?? "devnet"} — Programme :{" "}
          <code style={{ fontFamily: "monospace" }}>
            Stk1NGpRoGram111111111111111111111111111111
          </code>
        </div>
      </main>
    </div>
  );
};

const App: FC = () => {
  const network =
    (process.env.REACT_APP_NETWORK as WalletAdapterNetwork) ??
    WalletAdapterNetwork.Devnet;

  const endpoint = useMemo(() => clusterApiUrl(network), [network]);

  const wallets = useMemo(
    () => [new PhantomWalletAdapter(), new SolflareWalletAdapter()],
    []
  );

  return (
    <ConnectionProvider endpoint={endpoint}>
      <WalletProvider wallets={wallets} autoConnect>
        <WalletModalProvider>
          <AppContent />
        </WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
};

export default App;
