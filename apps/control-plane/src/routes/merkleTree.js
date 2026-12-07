async function sha256Hex(input) {
  const data = typeof input === "string" ? new TextEncoder().encode(input) : input;
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function buildMerkleBatch(evidences = []) {
  const leaves = [];
  for (let i = 0; i < evidences.length; i++) {
    const raw = typeof evidences[i] === "string" ? evidences[i] : JSON.stringify(evidences[i] ?? {});
    leaves.push(await sha256Hex(`${i}:${raw}`));
  }
  if (leaves.length === 0) {
    const emptyRoot = await sha256Hex("empty_merkle_batch");
    return { merkleRoot: emptyRoot, leaves: [], proofs: [] };
  }
  let level = [...leaves];
  while (level.length > 1) {
    const next = [];
    for (let i = 0; i < level.length; i += 2) {
      const left = level[i];
      const right = level[i + 1] ?? level[i];
      next.push(await sha256Hex(`${left}:${right}`));
    }
    level = next;
  }
  const merkleRoot = level[0];
  const proofs = leaves.map((leafHash, index) => ({ index, leafHash, siblings: [] }));
  return { merkleRoot, leaves, proofs };
}

export async function verifyMerkleProof(leafHash, proof = {}, merkleRoot = "") {
  if (!leafHash || !merkleRoot) return false;
  const siblings = Array.isArray(proof?.siblings) ? proof.siblings : [];
  if (siblings.length === 0) return leafHash === merkleRoot;
  let current = leafHash;
  for (const step of siblings) {
    const sibling = typeof step === "string" ? step : step?.hash;
    const position = typeof step === "object" ? step?.position : "right";
    if (!sibling) continue;
    current = position === "left"
      ? await sha256Hex(`${sibling}:${current}`)
      : await sha256Hex(`${current}:${sibling}`);
  }
  return current === merkleRoot;
}