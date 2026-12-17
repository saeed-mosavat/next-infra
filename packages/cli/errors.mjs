export class CliError extends Error {
  constructor(code, exitCode, message) {
    super(message)
    this.code = code
    this.exitCode = exitCode
  }
}

export function usage(message) {
  return new CliError('INVALID_ARGUMENTS', 2, message)
}

export function invalid(message) {
  return new CliError('INVALID_CONFIGURATION', 3, message)
}
