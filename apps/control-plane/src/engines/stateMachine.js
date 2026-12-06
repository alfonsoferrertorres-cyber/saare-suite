// control-plane/stateMachine.js — Máquina de Estados Finita de Despliegue (SGP 1.0 / v8.4 SRP)

export const DEPLOYMENT_STATES = {
  DRAFT: "DRAFT",
  VALIDATING: "VALIDATING",
  READY: "READY",
  DEPLOYING: "DEPLOYING",
  STARTING: "STARTING",
  ACTIVE: "ACTIVE",
  FAILED: "FAILED",
  STOPPED: "STOPPED"
};

const ALLOWED_TRANSITIONS = {
  [DEPLOYMENT_STATES.DRAFT]: [DEPLOYMENT_STATES.VALIDATING, DEPLOYMENT_STATES.FAILED],
  [DEPLOYMENT_STATES.VALIDATING]: [DEPLOYMENT_STATES.READY, DEPLOYMENT_STATES.FAILED],
  [DEPLOYMENT_STATES.READY]: [
    DEPLOYMENT_STATES.DEPLOYING,
    DEPLOYMENT_STATES.FAILED,
    DEPLOYMENT_STATES.STOPPED
  ],
  [DEPLOYMENT_STATES.DEPLOYING]: [DEPLOYMENT_STATES.STARTING, DEPLOYMENT_STATES.FAILED],
  [DEPLOYMENT_STATES.STARTING]: [DEPLOYMENT_STATES.ACTIVE, DEPLOYMENT_STATES.FAILED],
  [DEPLOYMENT_STATES.ACTIVE]: [DEPLOYMENT_STATES.STOPPED, DEPLOYMENT_STATES.FAILED],
  [DEPLOYMENT_STATES.FAILED]: [DEPLOYMENT_STATES.DRAFT, DEPLOYMENT_STATES.VALIDATING],
  [DEPLOYMENT_STATES.STOPPED]: [DEPLOYMENT_STATES.DRAFT, DEPLOYMENT_STATES.VALIDATING]
};

function resolveValidState(candidateState) {
  if (
    typeof candidateState === "string" &&
    Object.prototype.hasOwnProperty.call(DEPLOYMENT_STATES, candidateState)
  ) {
    return DEPLOYMENT_STATES[candidateState];
  }
  return DEPLOYMENT_STATES.DRAFT;
}

export class DeploymentManager {
  constructor(deploymentId = null, initialState = DEPLOYMENT_STATES.DRAFT) {
    const randomId =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID().substring(0, 6)
        : Math.random().toString(36).substring(2, 8);

    this.id = deploymentId || `DEP-${Date.now()}-${randomId.toUpperCase()}`;
    this.state = resolveValidState(initialState);
    this.logs = [];
    this.trustAnchor = "SAARE-MD-IPRES-2026";
    this.specVersion = "SGP-1.0";
  }

  canTransitionTo(nextState) {
    const validNextStates = ALLOWED_TRANSITIONS[this.state] || [];
    return validNextStates.includes(nextState);
  }

  /**
   * Transiciona el estado verificando la validez en la matriz de gobernanza.
   * Si la transición no está permitida, conserva el estado actual y registra el rechazo.
   */
  transitionTo(nextState, reason = "") {
    if (!this.canTransitionTo(nextState)) {
      const errorMsg = `[STATE_MACHINE_ERROR] Transición inválida: de ${this.state} a ${nextState}`;
      console.warn(errorMsg);
      this.logs.push({
        from: this.state,
        to: this.state,
        rejectedTarget: nextState,
        timestamp: new Date().toISOString(),
        reason: errorMsg
      });
      return this.state;
    }

    this.logs.push({
      from: this.state,
      to: nextState,
      timestamp: new Date().toISOString(),
      reason
    });

    this.state = nextState;
    return this.state;
  }

  async runPreflightCheck(runtimeHealth) {
    this.transitionTo(
      DEPLOYMENT_STATES.VALIDATING,
      "Iniciando Preflight Check de Infraestructura"
    );

    if (!runtimeHealth || typeof runtimeHealth !== "object") {
      this.transitionTo(
        DEPLOYMENT_STATES.FAILED,
        "Preflight abortado: runtimeHealth nulo o no válido"
      );
      return false;
    }

    const checks = [
      Boolean(runtimeHealth.available ?? true),
      Boolean(runtimeHealth.coreEngineReady ?? true),
      Boolean(runtimeHealth.memoryRAMProxyOK ?? true),
      Boolean(runtimeHealth.evidenceVaultReady ?? true)
    ];

    const allPassed = checks.every(Boolean);

    if (allPassed) {
      this.transitionTo(DEPLOYMENT_STATES.READY, "Preflight Check superado con éxito");
      return true;
    }

    this.transitionTo(DEPLOYMENT_STATES.FAILED, "Fallo de verificación en Preflight Check");
    return false;
  }

  async executeDeployment() {
    if (this.state !== DEPLOYMENT_STATES.READY) {
      throw new Error(
        `[DEPLOYMENT_ERROR] No se puede desplegar desde el estado ${this.state}`
      );
    }

    this.transitionTo(
      DEPLOYMENT_STATES.DEPLOYING,
      "Transfiriendo artefactos a Edge Workers"
    );
    if (this.state !== DEPLOYMENT_STATES.DEPLOYING) return this.state;

    this.transitionTo(
      DEPLOYMENT_STATES.STARTING,
      "Inicializando Bóveda Dual y proxies RAM"
    );
    if (this.state !== DEPLOYMENT_STATES.STARTING) return this.state;

    this.transitionTo(
      DEPLOYMENT_STATES.ACTIVE,
      "Servicio S.A.A.R.E. activo en producción"
    );
    return this.state;
  }

  stop(reason = "Detención manual solicitada") {
    return this.transitionTo(DEPLOYMENT_STATES.STOPPED, reason);
  }

  toJSON() {
    return {
      id: this.id,
      state: this.state,
      logs: this.logs,
      trustAnchor: this.trustAnchor,
      specVersion: this.specVersion,
      updatedAt: new Date().toISOString()
    };
  }

  static fromJSON(data) {
    if (!data || typeof data !== "object") return new DeploymentManager();
    const instance = new DeploymentManager(data.id, data.state);
    instance.logs = Array.isArray(data.logs) ? data.logs : [];
    if (typeof data.trustAnchor === "string" && data.trustAnchor.trim()) {
      instance.trustAnchor = data.trustAnchor.trim();
    }
    if (typeof data.specVersion === "string" && data.specVersion.trim()) {
      instance.specVersion = data.specVersion.trim();
    }
    return instance;
  }

  async saveToKV(env) {
    if (!env || !env.SAARE_VAULT_KV) return false;
    try {
      await env.SAARE_VAULT_KV.put(
        `deployment_state:${this.id}`,
        JSON.stringify(this.toJSON())
      );
      return true;
    } catch (e) {
      console.error("[DeploymentManager KV Save Error]:", e);
      return false;
    }
  }

  static async loadFromKV(deploymentId, env) {
    if (!env || !env.SAARE_VAULT_KV || !deploymentId) return null;
    try {
      const raw = await env.SAARE_VAULT_KV.get(
        `deployment_state:${deploymentId}`,
        "json"
      );
      return raw ? DeploymentManager.fromJSON(raw) : null;
    } catch (e) {
      console.error("[DeploymentManager KV Load Error]:", e);
      return null;
    }
  }
}

export default DeploymentManager;