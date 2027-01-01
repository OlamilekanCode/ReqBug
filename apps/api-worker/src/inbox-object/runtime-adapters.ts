import type {
  Clock,
  ExpiryScheduler,
  SecureValueGenerator,
} from '@reqbug/core'

export interface PresetCapabilities {
  readonly inboxId: string
  readonly ingestToken: string
  readonly readToken: string
}

export class SystemClock
  implements Clock {
  nowMilliseconds(): number {
    return Date.now()
  }
}

export class PresetSecureValueGenerator
  implements SecureValueGenerator {
  private capabilityIndex = 0

  constructor(
    private readonly values:
      PresetCapabilities,
  ) {}

  generateInboxId(): string {
    return this.values.inboxId
  }

  generateCapabilityToken(): string {
    const token =
      this.capabilityIndex === 0
        ? this.values.ingestToken
        : this.capabilityIndex === 1
          ? this.values.readToken
          : null

    if (token === null) {
      throw new Error(
        'All preset capabilities have already been consumed.',
      )
    }

    this.capabilityIndex += 1

    return token
  }
}

export const EXPIRY_WARNING_LEAD_MS =
  5 * 60 * 1000

/**
 * A Durable Object has a single alarm. It first fires shortly before expiry
 * so connected dashboards can be warned; rescheduling from inside the
 * warning window then targets the expiry itself.
 */
export class DurableObjectExpiryScheduler
  implements ExpiryScheduler {
  constructor(
    private readonly storage:
      DurableObjectStorage,

    private readonly clock: Clock,
  ) {}

  async scheduleInboxExpiry({
    expiresAtMs,
  }: {
    readonly inboxId: string
    readonly expiresAtMs: number
  }): Promise<void> {
    const warningAtMs =
      expiresAtMs -
      EXPIRY_WARNING_LEAD_MS

    await this.storage.setAlarm(
      this.clock.nowMilliseconds() <
        warningAtMs
        ? warningAtMs
        : expiresAtMs,
    )
  }
}
