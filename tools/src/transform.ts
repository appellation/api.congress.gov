import type {
  EndpointShape,
  OpenAPISpec,
  SchemaObject,
  isReferenceObject,
} from "./types.js";

/**
 * Adds common schemas used by all wrapped responses
 */
function addCommonSchemas(spec: OpenAPISpec): void {
  // Pagination schema
  spec.components.schemas["Pagination"] = {
    type: "object",
    properties: {
      count: { type: "integer", description: "Total number of results" },
      next: {
        type: "string",
        format: "uri",
        description: "URL to the next page of results",
      },
      prev: {
        type: "string",
        format: "uri",
        description: "URL to the previous page of results",
      },
    },
  };

  // Request info schema
  spec.components.schemas["RequestInfo"] = {
    type: "object",
    properties: {
      contentType: { type: "string", description: "The content type of the response" },
      format: { type: "string", description: "The format of the response (json or xml)" },
    },
  };
}

/**
 * Creates a wrapper schema for an endpoint response
 */
function createWrapperSchema(
  spec: OpenAPISpec,
  originalRef: string,
  shape: EndpointShape
): string {
  const originalName = originalRef.split("/").pop()!;
  const wrapperName = `${originalName}Response`;

  // Don't recreate if already exists
  if (spec.components.schemas[wrapperName]) {
    return wrapperName;
  }

  // Build the resource schema - array or single item
  const resourceSchema: SchemaObject = shape.isArray
    ? { type: "array", items: { $ref: originalRef } }
    : { $ref: originalRef };

  // Build properties object
  const properties: Record<string, SchemaObject> = {
    [shape.resourceKey]: resourceSchema,
    request: { $ref: "#/components/schemas/RequestInfo" },
  };

  if (shape.hasPagination) {
    properties["pagination"] = { $ref: "#/components/schemas/Pagination" };
  }

  // Create the wrapper schema
  spec.components.schemas[wrapperName] = {
    type: "object",
    properties,
    required: [shape.resourceKey, "request"],
  };

  return wrapperName;
}

/**
 * Transforms the OpenAPI spec to use proper wrapper schemas
 */
export function transformSpec(
  spec: OpenAPISpec,
  shapes: EndpointShape[]
): OpenAPISpec {
  // Create a map for quick lookup
  const shapeMap = new Map(shapes.map((s) => [s.path, s]));

  // Add common schemas first
  addCommonSchemas(spec);

  // Track transformations for logging
  let transformed = 0;
  let skipped = 0;

  for (const [path, pathItem] of Object.entries(spec.paths)) {
    const shape = shapeMap.get(path);

    if (!shape) {
      skipped++;
      continue;
    }

    if (!pathItem.get?.responses?.["200"]) {
      skipped++;
      continue;
    }

    const response = pathItem.get.responses["200"];
    const jsonContent = response.content?.["application/json"];

    if (!jsonContent?.schema) {
      skipped++;
      continue;
    }

    // Get the original reference
    const schema = jsonContent.schema;
    const originalRef = "$ref" in schema ? schema.$ref : null;

    if (!originalRef) {
      skipped++;
      continue;
    }

    // Create wrapper schema
    const wrapperName = createWrapperSchema(spec, originalRef, shape);
    const wrapperRef = `#/components/schemas/${wrapperName}`;

    // Update JSON response schema
    jsonContent.schema = { $ref: wrapperRef };

    // Update XML response schema if present
    if (response.content?.["application/xml"]) {
      response.content["application/xml"].schema = { $ref: wrapperRef };
    }

    transformed++;
  }

  console.log(`Transformed ${transformed} endpoints, skipped ${skipped}`);

  return spec;
}

/**
 * Gets a summary of what wrapper schemas were created
 */
export function getTransformationSummary(spec: OpenAPISpec): string[] {
  const wrapperSchemas = Object.keys(spec.components.schemas).filter((name) =>
    name.endsWith("Response")
  );
  return wrapperSchemas;
}
