export type Permission = "server.settings" | "channels.manage" | "channels.delete" | "roles.manage" | "roles.delete" | "messages.send" | "invites.manage"
  | "backups.create" | "backups.restore" | "logs.view" | "logs.export" | "reviews.moderate" | "wall.manage";

export interface Me { id: string; username: string; avatar_url: string | null; is_owner: boolean; csrf_token: string; permissions: Permission[] }

export interface BotStatus {
  online: boolean; link: boolean; gateway_ready: boolean; transport: string; latency_ms: number | null; started_at: string | null;
  last_seen_at: string | null; name: string | null; avatar_url: string | null; id: string | null; version: string | null; outbox_depth: number;
}
export interface Overview {
  connected_servers: number; managed_servers: number; members: number; channels: number; roles: number; messages_sent: number;
  successful_operations: number; bot: BotStatus;
}
export interface Server {
  id: string; name: string; icon_url: string | null; member_count: number | null; channel_count: number; role_count: number; connected: boolean;
  operations: number; last_backup_at: string | null; protected_channel_ids: string[]; first_seen_at: string; updated_at: string;
}
export type ChannelType = "text" | "voice" | "category" | "announcement" | "forum" | "stage" | "media" | "other";
export interface Overwrite { target_id: string; target_type: "role" | "member"; allow: string; deny: string }
export interface Channel {
  id: string; name: string; type: ChannelType; position: number; parent_id: string | null; topic: string | null; nsfw: boolean; slowmode: number;
  user_limit: number | null; overwrites: Overwrite[]; protected: string | null;
}
export interface Role {
  id: string; name: string; color: number; position: number; hoist: boolean; mentionable: boolean; permissions: string; managed: boolean;
  is_default: boolean; blocked: string | null; members: number | null;
}
export interface Live {
  id: string; icon_url: string | null; member_count: number | null; community: boolean; boosts: number; boost_level: number; created_at: string;
  settings: {
    name: string; description: string | null; verification_level: number; default_notifications: number; explicit_content_filter: number;
    afk_channel_id: string | null; afk_timeout: number; system_channel_id: string | null;
  };
  channels: Channel[]; roles: Role[]; bot: { id: string; permissions: string; top_role: string };
  actor: { in_server: boolean; is_server_owner: boolean; permissions: string };
}
export interface Invite {
  code: string; url: string; channel_id: string | null; channel_name: string | null; uses: number; max_uses: number; max_age: number;
  temporary: boolean; inviter: string | null; created_at: string | null; expires_at: string | null;
}
export type Status = "pending" | "running" | "completed" | "failed" | "cancelled" | "rejected";
export interface Activity {
  id: string; operation_id: string; server_id: string | null; server_name_snapshot: string | null; administrator_id: string | null;
  administrator_name: string | null; action_type: string; action_category: string; target_resource_id: string | null;
  target_resource_name: string | null; status: Status; result: string | null; error_code: string | null; error_message: string | null;
  quantity: number | null; requested_at: string; started_at: string | null; completed_at: string | null; duration_ms: number | null;
}
export interface ActivityDetail extends Activity {
  before_state: unknown; after_state: unknown; request_params: unknown; confirmation: unknown;
  events: { event_id: string; status: string; result: string | null; occurred_at: string; received_at: string }[];
}
export interface Statistics {
  total: number; successful: number; failed: number; today: number; week: number; month: number; timezone: string;
  daily: { day: string; ok: number; bad: number }[]; servers: { id: string; name: string; count: number }[];
  actions: { name: string; count: number }[]; errors: Activity[];
}
export interface Backup {
  id: string; operation_id: string; label: string; automatic: boolean; channel_count: number; role_count: number; created_at: string;
  created_by: string | null; bytes: number;
}
export interface Schedule {
  id: string; channel_id: string; channel_name: string; params: { content?: string; embed?: { title?: string } }; run_at: string;
  status: "scheduled" | "dispatched" | "cancelled" | "missed"; operation_id: string | null;
}
export interface Review { id: string; display_name: string; rating: number; body: string; created_at: string; status: "pending" | "approved" | "rejected"; reply: { body: string; created_at: string } | null }
export interface WallEntry { id: string; server_name: string; reason: string; event_at: string; invite_url: string | null; icon_url: string | null; image_url: string | null }
export interface WallAdminEntry extends WallEntry {
  server_id: string; operation_id: string; status: "awaiting_consent" | "published" | "removed"; content_hash: string; consent_at: string | null;
  consent_basis: "server_owner" | "vouched" | null; can_publish: boolean; updated_at: string;
}
export interface Admin {
  id: string; username: string | null; avatar_url: string | null; is_owner: boolean; permissions: Permission[]; all_servers: boolean;
  server_ids: string[]; active: boolean; created_at: string; last_login_at: string | null; sessions: number;
}
