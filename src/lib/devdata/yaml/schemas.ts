/*
 * Local schemas for config files, written for FreeTool (no network). They check the structure
 * that matters most and catch typos; they are not the complete upstream schemas:
 *
 *   Docker Compose: every top-level and service key of the Compose Specification is known, so a
 *     misspelt key is reported; services need an image or a build; common value shapes checked.
 *   Kubernetes: apiVersion, kind and metadata.name for every object, plus the required fields of
 *     Pod, Deployment, StatefulSet, DaemonSet, ReplicaSet, Job, CronJob, Service, ConfigMap,
 *     Secret, Ingress, Namespace and PersistentVolumeClaim, and container basics.
 */

const COMPOSE_SERVICE_KEYS = [
  'annotations', 'attach', 'blkio_config', 'build', 'cap_add', 'cap_drop', 'cgroup', 'cgroup_parent', 'command', 'configs', 'container_name', 'cpu_count', 'cpu_percent', 'cpu_shares', 'cpu_quota', 'cpu_period', 'cpu_rt_period', 'cpu_rt_runtime', 'cpus', 'cpuset', 'credential_spec', 'depends_on', 'deploy', 'develop', 'device_cgroup_rules', 'devices', 'dns', 'dns_opt', 'dns_search', 'domainname', 'driver_opts', 'entrypoint', 'env_file', 'environment', 'expose', 'extends', 'external_links', 'extra_hosts', 'gpus', 'group_add', 'healthcheck', 'hostname', 'image', 'init', 'ipc', 'isolation', 'labels', 'label_file', 'links', 'logging', 'mac_address', 'mem_limit', 'mem_reservation', 'mem_swappiness', 'memswap_limit', 'models', 'network_mode', 'networks', 'oom_kill_disable', 'oom_score_adj', 'pid', 'pids_limit', 'platform', 'ports', 'post_start', 'pre_stop', 'privileged', 'profiles', 'provider', 'pull_policy', 'pull_refresh_after', 'read_only', 'restart', 'runtime', 'scale', 'secrets', 'security_opt', 'shm_size', 'stdin_open', 'stop_grace_period', 'stop_signal', 'storage_opt', 'sysctls', 'tmpfs', 'tty', 'ulimits', 'use_api_socket', 'user', 'userns_mode', 'uts', 'volumes', 'volumes_from', 'working_dir',
];

const listOrDict = { anyOf: [{ type: 'array', items: { type: ['string', 'number', 'boolean', 'null'] } }, { type: 'object', additionalProperties: { type: ['string', 'number', 'boolean', 'null'] } }] };
const stringOrList = { anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] };

export const COMPOSE_SCHEMA = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  title: 'Docker Compose (FreeTool core checks)',
  type: 'object',
  propertyNames: { anyOf: [{ enum: ['version', 'name', 'include', 'services', 'networks', 'volumes', 'secrets', 'configs', 'models'] }, { pattern: '^x-' }] },
  properties: {
    version: { type: 'string', $comment: 'Obsolete in the Compose Specification; ignored by Docker Compose v2.' },
    name: { type: 'string', pattern: '^[a-z0-9][a-z0-9_-]*$' },
    services: {
      type: 'object',
      additionalProperties: {
        type: 'object',
        propertyNames: { anyOf: [{ enum: COMPOSE_SERVICE_KEYS }, { pattern: '^x-' }] },
        anyOf: [{ required: ['image'] }, { required: ['build'] }, { required: ['extends'] }, { required: ['provider'] }],
        properties: {
          image: { type: 'string' },
          build: { anyOf: [{ type: 'string' }, { type: 'object', properties: { context: { type: 'string' }, dockerfile: { type: 'string' }, args: listOrDict, target: { type: 'string' } } }] },
          command: { anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }, { type: 'null' }] },
          entrypoint: { anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }, { type: 'null' }] },
          environment: listOrDict,
          env_file: { anyOf: [{ type: 'string' }, { type: 'array' }] },
          ports: { type: 'array', items: { anyOf: [{ type: 'string', pattern: '^[0-9a-zA-Z.:\\[\\]/${}_-]+$' }, { type: 'integer' }, { type: 'object', properties: { target: { type: ['integer', 'string'] }, published: { type: ['integer', 'string'] }, protocol: { enum: ['tcp', 'udp'] }, mode: { enum: ['host', 'ingress'] } } }] } },
          expose: { type: 'array', items: { type: ['string', 'integer'] } },
          volumes: { type: 'array', items: { anyOf: [{ type: 'string' }, { type: 'object', required: ['type'], properties: { type: { enum: ['bind', 'volume', 'tmpfs', 'npipe', 'cluster', 'image'] }, source: { type: 'string' }, target: { type: 'string' }, read_only: { type: 'boolean' } } }] } },
          depends_on: { anyOf: [{ type: 'array', items: { type: 'string' } }, { type: 'object', additionalProperties: { type: 'object', properties: { condition: { enum: ['service_started', 'service_healthy', 'service_completed_successfully'] }, restart: { type: 'boolean' }, required: { type: 'boolean' } } } }] },
          restart: { enum: ['no', 'always', 'on-failure', 'unless-stopped'], $comment: 'on-failure:N is also allowed' },
          networks: { anyOf: [{ type: 'array', items: { type: 'string' } }, { type: 'object' }] },
          labels: listOrDict,
          dns: stringOrList,
          healthcheck: { type: 'object', properties: { test: { anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] }, interval: { type: 'string' }, timeout: { type: 'string' }, retries: { type: 'integer' }, start_period: { type: 'string' }, disable: { type: 'boolean' } } },
          container_name: { type: 'string' },
          privileged: { type: 'boolean' },
          read_only: { type: 'boolean' },
          tty: { type: 'boolean' },
          stdin_open: { type: 'boolean' },
          profiles: { type: 'array', items: { type: 'string' } },
          deploy: { type: ['object', 'null'], properties: { replicas: { type: 'integer', minimum: 0 }, mode: { enum: ['replicated', 'global', 'replicated-job', 'global-job'] } } },
        },
      },
    },
    networks: { type: 'object', additionalProperties: { type: ['object', 'null'] } },
    volumes: { type: 'object', additionalProperties: { type: ['object', 'null'] } },
    secrets: { type: 'object', additionalProperties: { type: 'object' } },
    configs: { type: 'object', additionalProperties: { type: 'object' } },
  },
};

const container = {
  type: 'object',
  required: ['name'],
  properties: {
    name: { type: 'string', pattern: '^[a-z0-9]([-a-z0-9]*[a-z0-9])?$', maxLength: 63 },
    image: { type: 'string' },
    command: { type: 'array', items: { type: 'string' } },
    args: { type: 'array', items: { type: 'string' } },
    ports: { type: 'array', items: { type: 'object', required: ['containerPort'], properties: { containerPort: { type: 'integer', minimum: 1, maximum: 65535 }, protocol: { enum: ['TCP', 'UDP', 'SCTP'] }, name: { type: 'string', maxLength: 15 } } } },
    env: { type: 'array', items: { type: 'object', required: ['name'], properties: { name: { type: 'string' }, value: { type: 'string' } } } },
    imagePullPolicy: { enum: ['Always', 'IfNotPresent', 'Never'] },
    resources: { type: 'object', properties: { limits: { type: 'object' }, requests: { type: 'object' } } },
  },
};
const podSpec = { type: 'object', required: ['containers'], properties: { containers: { type: 'array', minItems: 1, items: container }, initContainers: { type: 'array', items: container }, restartPolicy: { enum: ['Always', 'OnFailure', 'Never'] } } };
const template = { type: 'object', required: ['spec'], properties: { metadata: { type: 'object' }, spec: podSpec } };
const selector = { type: 'object', properties: { matchLabels: { type: 'object', additionalProperties: { type: 'string' } }, matchExpressions: { type: 'array' } } };
const workload = { type: 'object', required: ['selector', 'template'], properties: { replicas: { type: 'integer', minimum: 0 }, selector, template } };

const kind = (k: string, then: object) => ({ if: { properties: { kind: { const: k } }, required: ['kind'] }, then });

export const K8S_SCHEMA = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  title: 'Kubernetes object (FreeTool core checks)',
  type: 'object',
  required: ['apiVersion', 'kind', 'metadata'],
  properties: {
    apiVersion: { type: 'string', minLength: 1 },
    kind: { type: 'string', pattern: '^[A-Z][A-Za-z]+$' },
    metadata: {
      type: 'object',
      anyOf: [{ required: ['name'] }, { required: ['generateName'] }],
      properties: {
        name: { type: 'string', maxLength: 253, pattern: '^[a-z0-9]([-a-z0-9.]*[a-z0-9])?$' },
        namespace: { type: 'string', maxLength: 63, pattern: '^[a-z0-9]([-a-z0-9]*[a-z0-9])?$' },
        labels: { type: 'object', additionalProperties: { type: 'string' } },
        annotations: { type: 'object', additionalProperties: { type: 'string' } },
      },
    },
  },
  allOf: [
    kind('Pod', { required: ['spec'], properties: { spec: podSpec } }),
    kind('Deployment', { required: ['spec'], properties: { apiVersion: { const: 'apps/v1' }, spec: workload } }),
    kind('StatefulSet', { required: ['spec'], properties: { apiVersion: { const: 'apps/v1' }, spec: { ...workload, properties: { ...workload.properties, serviceName: { type: 'string' } } } } }),
    kind('DaemonSet', { required: ['spec'], properties: { apiVersion: { const: 'apps/v1' }, spec: { type: 'object', required: ['selector', 'template'], properties: { selector, template } } } }),
    kind('ReplicaSet', { required: ['spec'], properties: { apiVersion: { const: 'apps/v1' }, spec: workload } }),
    kind('Job', { required: ['spec'], properties: { apiVersion: { const: 'batch/v1' }, spec: { type: 'object', required: ['template'], properties: { template } } } }),
    kind('CronJob', { required: ['spec'], properties: { apiVersion: { const: 'batch/v1' }, spec: { type: 'object', required: ['schedule', 'jobTemplate'], properties: { schedule: { type: 'string' }, jobTemplate: { type: 'object', required: ['spec'], properties: { spec: { type: 'object', required: ['template'], properties: { template } } } } } } } }),
    kind('Service', { properties: { apiVersion: { const: 'v1' }, spec: { type: 'object', properties: { type: { enum: ['ClusterIP', 'NodePort', 'LoadBalancer', 'ExternalName'] }, selector: { type: 'object', additionalProperties: { type: 'string' } }, ports: { type: 'array', items: { type: 'object', required: ['port'], properties: { port: { type: 'integer', minimum: 1, maximum: 65535 }, targetPort: { type: ['integer', 'string'] }, nodePort: { type: 'integer', minimum: 1, maximum: 65535 }, protocol: { enum: ['TCP', 'UDP', 'SCTP'] } } } } } } } }),
    kind('ConfigMap', { properties: { apiVersion: { const: 'v1' }, data: { type: 'object', additionalProperties: { type: 'string' } }, binaryData: { type: 'object', additionalProperties: { type: 'string' } } } }),
    kind('Secret', { properties: { apiVersion: { const: 'v1' }, data: { type: 'object', additionalProperties: { type: 'string', pattern: '^[A-Za-z0-9+/]*={0,2}$' } }, stringData: { type: 'object', additionalProperties: { type: 'string' } }, type: { type: 'string' } } }),
    kind('Ingress', { required: ['spec'], properties: { apiVersion: { const: 'networking.k8s.io/v1' }, spec: { type: 'object', properties: { rules: { type: 'array', items: { type: 'object', properties: { host: { type: 'string' }, http: { type: 'object', required: ['paths'], properties: { paths: { type: 'array', items: { type: 'object', required: ['pathType', 'backend'], properties: { path: { type: 'string' }, pathType: { enum: ['Exact', 'Prefix', 'ImplementationSpecific'] } } } } } } } } } } } } }),
    kind('Namespace', { properties: { apiVersion: { const: 'v1' } } }),
    kind('PersistentVolumeClaim', { required: ['spec'], properties: { apiVersion: { const: 'v1' }, spec: { type: 'object', required: ['accessModes'], properties: { accessModes: { type: 'array', items: { enum: ['ReadWriteOnce', 'ReadOnlyMany', 'ReadWriteMany', 'ReadWriteOncePod'] } } } } } }),
  ],
};

export type ConfigKind = 'compose' | 'kubernetes';

/** Which built-in schema fits a document, if any. */
export const detectConfig = (doc: unknown): ConfigKind | null => {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return null;
  const o = doc as Record<string, unknown>;
  if (typeof o.apiVersion === 'string' && typeof o.kind === 'string') return 'kubernetes';
  if (o.services && typeof o.services === 'object') return 'compose';
  return null;
};
