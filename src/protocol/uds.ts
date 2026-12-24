/**
 * UDS nach ISO 14229: Dienste, negative Antwortcodes und Hilfsfunktionen.
 * Wird von Treibern mit "uds.*"-Fähigkeit genutzt (J2534, DoIP, ELM327 eingeschränkt).
 */
import { l, TextError } from "../core/lang";

export const SID = {
  DiagnosticSessionControl: 0x10,
  EcuReset: 0x11,
  ClearDiagnosticInformation: 0x14,
  ReadDTCInformation: 0x19,
  ReadDataByIdentifier: 0x22,
  SecurityAccess: 0x27,
  CommunicationControl: 0x28,
  WriteDataByIdentifier: 0x2e,
  InputOutputControl: 0x2f,
  RoutineControl: 0x31,
  RequestDownload: 0x34,
  TransferData: 0x36,
  RequestTransferExit: 0x37,
  TesterPresent: 0x3e,
} as const;

export const SESSION = { default: 0x01, programming: 0x02, extended: 0x03 } as const;

/** Standard-DIDs zur Steuergeräte-Identifikation (ISO 14229-1 Anhang C). */
export const DID = {
  sparePartNumber: 0xf187,
  softwareVersion: 0xf189,
  serialNumber: 0xf18c,
  vin: 0xf190,
  hardwareVersion: 0xf191,
  systemName: 0xf197,
} as const;

export const NRC: Record<number, string> = {
  0x10: "generalReject",
  0x11: "serviceNotSupported",
  0x12: "subFunctionNotSupported",
  0x13: "incorrectMessageLengthOrInvalidFormat",
  0x21: "busyRepeatRequest",
  0x22: "conditionsNotCorrect",
  0x24: "requestSequenceError",
  0x31: "requestOutOfRange",
  0x33: "securityAccessDenied",
  0x35: "invalidKey",
  0x36: "exceedNumberOfAttempts",
  0x37: "requiredTimeDelayNotExpired",
  0x72: "generalProgrammingFailure",
  0x78: "responsePending",
  0x7e: "subFunctionNotSupportedInActiveSession",
  0x7f: "serviceNotSupportedInActiveSession",
};

export class UdsError extends Error {
  constructor(public sid: number, public nrc: number) {
    super(`UDS 0x${sid.toString(16)}: ${NRC[nrc] ?? "unknown"} (0x${nrc.toString(16)})`);
  }
}

/** Prüft eine Antwort: positiv = SID + 0x40, negativ = 7F SID NRC. */
export function checkResponse(sid: number, resp: number[]): number[] {
  if (resp[0] === 0x7f) throw new UdsError(resp[1], resp[2]);
  if (resp[0] !== sid + 0x40) throw new TextError(l("Unerwartete Antwort auf {0}", "Unexpected response to {0}", `0x${sid.toString(16)}`));
  return resp.slice(1);
}

export const readDid = (did: number) => [SID.ReadDataByIdentifier, did >> 8, did & 0xff];
export const writeDid = (did: number, data: number[]) => [SID.WriteDataByIdentifier, did >> 8, did & 0xff, ...data];
export const startRoutine = (id: number, opt: number[] = []) => [SID.RoutineControl, 0x01, id >> 8, id & 0xff, ...opt];
export const routineResult = (id: number) => [SID.RoutineControl, 0x03, id >> 8, id & 0xff];

/** Bekannte Steuergeräte-Adressen auf 11-Bit-CAN (OBD-Bereich, herstellerneutral). */
export const OBD_ECUS = [
  { tx: 0x7e0, rx: 0x7e8 },
  { tx: 0x7e1, rx: 0x7e9 },
  { tx: 0x7e2, rx: 0x7ea },
  { tx: 0x7e3, rx: 0x7eb },
];
