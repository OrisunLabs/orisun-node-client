export {
  EventStoreClient,
  Event,
  EventToSave,
  SaveEventsRequest,
  SaveEventsV2Request,
  ConsistencyObservation,
  GetEventsRequest,
  GetLatestByCriteriaRequest,
  GetLatestByCriteriaResponse,
  LatestCriterionResult,
  SubscribeRequest,
  WriteResult,
  GetWriteContextRequest,
  WriteContext,
  Position,
  Query,
  Criterion,
  Tag,
  ValueType,
  ConditionCombinator,
  IndexField,
  IndexCondition,
  CreateIndexRequest,
  CreateIndexResponse,
  DropIndexRequest,
  DropIndexResponse,
  IndexState,
  IndexDefinition,
  ListIndexesResponse,
  GetIndexResponse,
  StorageBackend,
  ServerCapability,
  ServerInfo,
  EventStoreClientOptions,
  Logger
} from './client';

export {
  AdminClient,
  GetEventCountRequest,
  GetEventCountResponse,
  BoundaryPlacement,
  BoundaryStatus,
  BoundaryPosition,
  BoundaryInfo,
  CreateBoundaryRequest,
  CreateBoundaryResponse,
  ListBoundariesResponse,
  GetBoundaryResponse,
  AdminClientOptions
} from './admin-client';

import { EventStoreClient } from './client';

// Re-export EventStoreClient as default for convenience
export { EventStoreClient as default };
