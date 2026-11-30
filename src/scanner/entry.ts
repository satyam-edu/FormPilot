import { createController } from '../fill/controller'

const isolatedWorld = globalThis as typeof globalThis & {
  formPilotController?: ReturnType<typeof createController>
  formPilotScanResult: ReturnType<ReturnType<typeof createController>['scan']>
}
isolatedWorld.formPilotController ??= createController(document)
isolatedWorld.formPilotScanResult = isolatedWorld.formPilotController.scan()
