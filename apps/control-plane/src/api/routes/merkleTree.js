async function sha256Hex(input) {
  const data = typeof input === "string" ? new TextEncoder().encode(input) : input;
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function buildMerkleBatch(evidences = []) {
  const list = Array.isArray(evidences) ? evidences : [];

  if (list.length === 0) {
    const emptyRoot = await sha256Hex("empty_merkle_batch");
    return {
      merkleRoot: emptyRoot,
      leafCount: 0,
      leaves: [],
      proofs: []
    };
  }

  const leafNodes = [];
  for (let i = 0; i < list.length; i++) {
    const ev = list[i];
    const evidenceId =
      typeof ev === "object" && ev !== null
        ? String(ev.evidence_id || ev.evidenceId || ev.trace_id || ev.id || `EV-${i}`)
        : `EV-${i}`;
    const raw = typeof ev === "string" ? ev : JSON.stringify(ev ?? {});
    const leafHash = await sha256Hex(raw);
    leafNodes.push({ index: i, evidenceId, leafHash, proof: [] });
  }

  let levelHashes = leafNodes.map((n) => n.leafHash);

  while (levelHashes.length > 1) {
    const nextLevel = [];
    for (let i = 0; i < levelHashes.length; i += 2) {
      const left = levelHashes[i];
      const right = levelHashes[i + 1] ?? levelHashes[i];
      const hasRight = i + 1 < levelHashes.length;

      for (const node of leafNodes) {
        if (node.index === i) {
          node.proof.push({
            position: "right",
            hash: hasRight ? right : left
          });
        } else if (hasRight && node.index === i + 1) {
          node.proof.push({
            position: "left",
            hash: left
          });
        }
      }

      nextLevel.push(await sha256Hex(`${left}:${right}`));
    }
    levelHashes = nextLevel;
  }

  const merkleRoot = levelHashes[0];
  const proofs = leafNodes.map(({ index, evidenceId, leafHash, proof }) => ({
    index,
    evidenceId,
    leafHash,
    proof,
    siblings: proof
  }));

  return {
    merkleRoot,
    leafCount: leafNodes.length,
    leaves: leafNodes,
    proofs
  };
}

export async function verifyMerkleProof(leafHash, proof = [], merkleRoot = "") {
  const cleanLeaf = String(leafHash || "").trim().toLowerCase();
  const cleanRoot = String(merkleRoot || "").trim().toLowerCase();
  if (!cleanLeaf || !cleanRoot) return false;

  const steps = Array.isArray(proof)
    ? proof
    : Array.isArray(proof?.proof)
      ? proof.proof
      : Array.isArray(proof?.siblings)
        ? proof.siblings
        : [];

  if (steps.length === 0) return cleanLeaf === cleanRoot;

  let current = cleanLeaf;
  for (const step of steps) {
    const sibling = typeof step === "string" ? step : step?.hash;
    const rawPos = typeof step === "object" ? step?.position : "right";
    const position = String(rawPos || "right").trim().toLowerCase();
    if (!sibling) continue;
    const cleanSibling = String(sibling).trim().toLowerCase();
    current =
      position === "left"
        ? await sha256Hex(`${cleanSibling}:${current}`)
        : await sha256Hex(`${current}:${cleanSibling}`);
  }

  return current === cleanRoot;
}