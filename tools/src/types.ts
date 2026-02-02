// Discovered shape of an API endpoint response
export interface EndpointShape {
  path: string;
  resourceKey: string; // e.g., "members", "bill", "bills"
  hasPagination: boolean;
  isArray: boolean;
}

// OpenAPI spec types (simplified for our use case)
export interface OpenAPISpec {
  openapi: string;
  info: {
    title: string;
    version: string;
    description?: string;
  };
  paths: Record<string, PathItem>;
  components: {
    schemas: Record<string, SchemaObject>;
    parameters?: Record<string, ParameterObject>;
    securitySchemes?: Record<string, unknown>;
  };
  security?: unknown[];
  tags?: unknown[];
}

export interface PathItem {
  get?: OperationObject;
  post?: OperationObject;
  put?: OperationObject;
  delete?: OperationObject;
  patch?: OperationObject;
}

export interface OperationObject {
  tags?: string[];
  summary?: string;
  description?: string;
  parameters?: (ParameterObject | ReferenceObject)[];
  responses: Record<string, ResponseObject>;
}

export interface ParameterObject {
  name: string;
  in: "query" | "path" | "header" | "cookie";
  description?: string;
  required?: boolean;
  schema?: SchemaObject;
  example?: unknown;
}

export interface ReferenceObject {
  $ref: string;
}

export interface ResponseObject {
  description: string;
  content?: {
    "application/json"?: MediaTypeObject;
    "application/xml"?: MediaTypeObject;
  };
}

export interface MediaTypeObject {
  schema?: SchemaObject | ReferenceObject;
}

export interface SchemaObject {
  type?: string;
  format?: string;
  properties?: Record<string, SchemaObject | ReferenceObject>;
  items?: SchemaObject | ReferenceObject;
  required?: string[];
  example?: unknown;
  $ref?: string;
  xml?: { wrapped?: boolean };
  enum?: unknown[];
  description?: string;
  default?: unknown;
}

// Helper to check if something is a reference
export function isReferenceObject(
  obj: SchemaObject | ReferenceObject | undefined
): obj is ReferenceObject {
  return obj !== undefined && "$ref" in obj;
}
