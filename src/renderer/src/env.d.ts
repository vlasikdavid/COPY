import type { SvitloApi } from '../../shared/types'

declare global {
  interface Window {
    svitlo: SvitloApi
  }
}
