// Script de déploiement du programme de staking
// Utilisé par `anchor migrate` ou `anchor deploy`
import * as anchor from "@coral-xyz/anchor";

module.exports = async function (provider: anchor.AnchorProvider) {
  anchor.setProvider(provider);
  console.log("Déploiement du programme de staking...");
  console.log("Provider wallet:", provider.wallet.publicKey.toString());
  console.log("Cluster:", provider.connection.rpcEndpoint);
};
