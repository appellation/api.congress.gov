import type { EndpointShape, OpenAPISpec } from "./types.js";

const API_BASE = "https://api.congress.gov/v3";
const RATE_LIMIT_DELAY = 100;

// Same default values as discover.ts
const DEFAULT_PARAM_VALUES: Record<string, string | number> = {
  congress: 118,
  billType: "hr",
  billNumber: 1,
  lawType: "pub",
  lawNumber: 1,
  amendmentType: "hamdt",
  amendmentNumber: 1,
  bioguideId: "L000174",
  stateCode: "VA",
  district: 1,
  session: 1,
  voteNumber: 1,
  chamber: "house",
  committeeCode: "hsag00",
  reportType: "hrpt",
  reportNumber: 1,
  jacketNumber: 48144,
  eventId: "115538",
  volumeNumber: 166,
  issueNumber: 1,
  year: 2022,
  month: 1,
  day: 1,
  communicationType: "ec",
  communicationNumber: 1,
  requirementNumber: 8070,
  nominationNumber: 1,
  ordinal: 1,
  treatyNumber: 1,
  treatySuffix: "A",
};

const STRING_PARAM_VALUES: Record<string, string> = {
  crsReportNumber: "R47175",
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface ValidationError {
  path: string;
  message: string;
  expected?: string;
  actual?: string;
}

/**
 * Builds a sample URL path (duplicated from discover.ts for standalone usage)
 */
function buildSamplePath(
  path: string,
  parameters: any[],
  spec: OpenAPISpec,
): string | null {
  let result = path;

  for (const param of parameters) {
    let resolved = param;
    if ("$ref" in param) {
      const refPath = param.$ref.replace("#/components/parameters/", "");
      resolved = spec.components.parameters?.[refPath];
      if (!resolved) continue;
    }

    if (resolved.in !== "path") continue;

    let value: string | number | undefined = resolved.example;
    if (value === undefined) {
      if (resolved.name in STRING_PARAM_VALUES) {
        value = STRING_PARAM_VALUES[resolved.name];
      } else {
        value = DEFAULT_PARAM_VALUES[resolved.name];
      }
    }

    if (value === undefined) return null;
    result = result.replace(`{${resolved.name}}`, String(value));
  }

  if (result.includes("{")) return null;
  return result;
}

/**
 * Validates that a response has the expected structure based on the shape
 */
function validateResponseStructure(
  response: Record<string, unknown>,
  shape: EndpointShape,
): ValidationError[] {
  const errors: ValidationError[] = [];

  // Check for resource key
  if (!(shape.resourceKey in response)) {
    errors.push({
      path: shape.path,
      message: `Missing resource key`,
      expected: shape.resourceKey,
      actual: Object.keys(response).join(", "),
    });
  } else {
    // Check if array/non-array matches
    const resource = response[shape.resourceKey];
    const isArray = Array.isArray(resource);
    if (isArray !== shape.isArray) {
      errors.push({
        path: shape.path,
        message: `Resource type mismatch`,
        expected: shape.isArray ? "array" : "object",
        actual: isArray ? "array" : typeof resource,
      });
    }
  }

  // Check for request key
  if (!("request" in response)) {
    errors.push({
      path: shape.path,
      message: `Missing 'request' key`,
    });
  }

  // Check pagination if expected
  if (shape.hasPagination && !("pagination" in response)) {
    errors.push({
      path: shape.path,
      message: `Expected pagination but not found`,
    });
  }

  return errors;
}

/**
 * Validates the transformed spec against actual API responses
 */
export async function validateTransformedSpec(
  spec: OpenAPISpec,
  shapes: EndpointShape[],
  apiKey: string,
  sampleSize: number = 10,
): Promise<ValidationError[]> {
  const errors: ValidationError[] = [];

  // Sample a subset of shapes for validation
  const sampled = shapes.slice(0, sampleSize);

  console.log(`Validating ${sampled.length} endpoints...`);

  for (const shape of sampled) {
    const pathItem = spec.paths[shape.path];
    if (!pathItem?.get) continue;

    const samplePath = buildSamplePath(
      shape.path,
      pathItem.get.parameters ?? [],
      spec,
    );

    if (!samplePath) continue;

    const url = `${API_BASE}${samplePath}?api_key=${apiKey}&limit=1&format=json`;

    try {
      const res = await fetch(url);
      if (!res.ok) {
        errors.push({
          path: shape.path,
          message: `HTTP ${res.status}`,
        });
        continue;
      }

      const json = (await res.json()) as Record<string, unknown>;
      const structureErrors = validateResponseStructure(json, shape);
      errors.push(...structureErrors);

      if (structureErrors.length === 0) {
        console.log(`  ✓ ${shape.path}`);
      } else {
        console.log(`  ✗ ${shape.path}: ${structureErrors.length} error(s)`);
      }
    } catch (error) {
      errors.push({
        path: shape.path,
        message: `Fetch error: ${error instanceof Error ? error.message : String(error)}`,
      });
    }

    await sleep(RATE_LIMIT_DELAY);
  }

  return errors;
}

/**
 * Formats validation errors for display
 */
export function formatValidationErrors(errors: ValidationError[]): string {
  if (errors.length === 0) {
    return "All validations passed!";
  }

  return errors
    .map((e) => {
      let msg = `${e.path}: ${e.message}`;
      if (e.expected) msg += ` (expected: ${e.expected})`;
      if (e.actual) msg += ` (actual: ${e.actual})`;
      return msg;
    })
    .join("\n");
}
