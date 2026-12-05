export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      answer_shares: {
        Row: {
          created_at: string
          id: string
          message_id: string
          show_identity: boolean
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          message_id: string
          show_identity?: boolean
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          message_id?: string
          show_identity?: boolean
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "answer_shares_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "answer_shares_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "answer_shares_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      bands: {
        Row: {
          id: string
          label: string
          max_cents: number | null
          midpoint_cents: number
          min_cents: number
          sort: number
        }
        ComputedFields: never
        Insert: {
          id: string
          label: string
          max_cents?: number | null
          midpoint_cents: number
          min_cents: number
          sort: number
        }
        Update: {
          id?: string
          label?: string
          max_cents?: number | null
          midpoint_cents?: number
          min_cents?: number
          sort?: number
        }
        Relationships: []
      }
      bookmarks: {
        Row: {
          created_at: string
          group_id: string | null
          id: string
          message_id: string | null
          snapshot: NonNullable<Json>
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          group_id?: string | null
          id?: string
          message_id?: string | null
          snapshot: NonNullable<Json>
          user_id: string
        }
        Update: {
          created_at?: string
          group_id?: string | null
          id?: string
          message_id?: string | null
          snapshot?: NonNullable<Json>
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bookmarks_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "group_stats"
            referencedColumns: ["group_id"]
          },
          {
            foreignKeyName: "bookmarks_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookmarks_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookmarks_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookmarks_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      bounties: {
        Row: {
          band_id: string
          category: string | null
          created_at: string
          created_by: string | null
          ends_at: string
          id: string
          reward_cents: number
          slots: number
          status: string
        }
        ComputedFields: never
        Insert: {
          band_id: string
          category?: string | null
          created_at?: string
          created_by?: string | null
          ends_at: string
          id?: string
          reward_cents: number
          slots: number
          status?: string
        }
        Update: {
          band_id?: string
          category?: string | null
          created_at?: string
          created_by?: string | null
          ends_at?: string
          id?: string
          reward_cents?: number
          slots?: number
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "bounties_band_id_fkey"
            columns: ["band_id"]
            isOneToOne: false
            referencedRelation: "bands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bounties_category_fkey"
            columns: ["category"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["slug"]
          },
          {
            foreignKeyName: "bounties_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bounties_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      bounty_accepts: {
        Row: {
          accepted_at: string
          bounty_id: string
          id: string
          price_cents: number
          show_on_board: boolean
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string
          bounty_id: string
          id?: string
          price_cents: number
          show_on_board?: boolean
          status?: string
          user_id: string
        }
        Update: {
          accepted_at?: string
          bounty_id?: string
          id?: string
          price_cents?: number
          show_on_board?: boolean
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bounty_accepts_bounty_id_fkey"
            columns: ["bounty_id"]
            isOneToOne: false
            referencedRelation: "bounties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bounty_accepts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bounty_accepts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      bounty_claims: {
        Row: {
          accept_id: string
          amount_cents: number
          answer_deadline: string
          answers: number
          bounty_id: string
          id: string
          invitee_id: string
          inviter_id: string
          paid_at: string | null
          payable_at: string | null
          payout_id: string | null
          plan: string
          qualified_at: string | null
          redemption_id: string | null
          renewed_at: string | null
          reserved_at: string
          review: boolean
          review_reasons: string[]
          status: string
          updated_at: string
          void_reason: string | null
          voided_at: string | null
          waitlist_checked_at: string | null
        }
        ComputedFields: never
        Insert: {
          accept_id: string
          amount_cents: number
          answer_deadline: string
          answers?: number
          bounty_id: string
          id?: string
          invitee_id: string
          inviter_id: string
          paid_at?: string | null
          payable_at?: string | null
          payout_id?: string | null
          plan: string
          qualified_at?: string | null
          redemption_id?: string | null
          renewed_at?: string | null
          reserved_at?: string
          review?: boolean
          review_reasons?: string[]
          status?: string
          updated_at?: string
          void_reason?: string | null
          voided_at?: string | null
          waitlist_checked_at?: string | null
        }
        Update: {
          accept_id?: string
          amount_cents?: number
          answer_deadline?: string
          answers?: number
          bounty_id?: string
          id?: string
          invitee_id?: string
          inviter_id?: string
          paid_at?: string | null
          payable_at?: string | null
          payout_id?: string | null
          plan?: string
          qualified_at?: string | null
          redemption_id?: string | null
          renewed_at?: string | null
          reserved_at?: string
          review?: boolean
          review_reasons?: string[]
          status?: string
          updated_at?: string
          void_reason?: string | null
          voided_at?: string | null
          waitlist_checked_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bounty_claims_accept_id_fkey"
            columns: ["accept_id"]
            isOneToOne: false
            referencedRelation: "bounty_accepts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bounty_claims_bounty_id_fkey"
            columns: ["bounty_id"]
            isOneToOne: false
            referencedRelation: "bounties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bounty_claims_invitee_id_fkey"
            columns: ["invitee_id"]
            isOneToOne: true
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bounty_claims_invitee_id_fkey"
            columns: ["invitee_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bounty_claims_inviter_id_fkey"
            columns: ["inviter_id"]
            isOneToOne: false
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bounty_claims_inviter_id_fkey"
            columns: ["inviter_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bounty_claims_payout_fkey"
            columns: ["payout_id"]
            isOneToOne: false
            referencedRelation: "bounty_payouts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bounty_claims_redemption_id_fkey"
            columns: ["redemption_id"]
            isOneToOne: false
            referencedRelation: "invite_redemptions"
            referencedColumns: ["id"]
          },
        ]
      }
      bounty_payouts: {
        Row: {
          amount_cents: number
          created_at: string
          error: string | null
          id: string
          method: string
          paid_at: string | null
          status: string
          stripe_transfer_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          created_at?: string
          error?: string | null
          id?: string
          method?: string
          paid_at?: string | null
          status?: string
          stripe_transfer_id?: string | null
          user_id: string
        }
        Update: {
          amount_cents?: number
          created_at?: string
          error?: string | null
          id?: string
          method?: string
          paid_at?: string | null
          status?: string
          stripe_transfer_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bounty_payouts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bounty_payouts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      categories: {
        Row: {
          active: boolean
          label: string
          short_label: string
          slug: string
          sort: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          label: string
          short_label: string
          slug: string
          sort: number
        }
        Update: {
          active?: boolean
          label?: string
          short_label?: string
          slug?: string
          sort?: number
        }
        Relationships: []
      }
      category_changes: {
        Row: {
          created_at: string
          from_category: string | null
          id: string
          to_category: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          from_category?: string | null
          id?: string
          to_category: string
          user_id: string
        }
        Update: {
          created_at?: string
          from_category?: string | null
          id?: string
          to_category?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "category_changes_from_category_fkey"
            columns: ["from_category"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["slug"]
          },
          {
            foreignKeyName: "category_changes_to_category_fkey"
            columns: ["to_category"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["slug"]
          },
          {
            foreignKeyName: "category_changes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "category_changes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      daily_questions: {
        Row: {
          asked_by_user_id: string | null
          candidate_id: string | null
          edited_at: string | null
          group_id: string
          id: string
          published_at: string
          question_date: string
          source: string
          text: string
          theme: string | null
        }
        ComputedFields: never
        Insert: {
          asked_by_user_id?: string | null
          candidate_id?: string | null
          edited_at?: string | null
          group_id: string
          id?: string
          published_at?: string
          question_date: string
          source: string
          text: string
          theme?: string | null
        }
        Update: {
          asked_by_user_id?: string | null
          candidate_id?: string | null
          edited_at?: string | null
          group_id?: string
          id?: string
          published_at?: string
          question_date?: string
          source?: string
          text?: string
          theme?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "daily_questions_asked_by_user_id_fkey"
            columns: ["asked_by_user_id"]
            isOneToOne: false
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "daily_questions_asked_by_user_id_fkey"
            columns: ["asked_by_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "daily_questions_candidate_fkey"
            columns: ["candidate_id"]
            isOneToOne: false
            referencedRelation: "question_candidates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "daily_questions_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "group_stats"
            referencedColumns: ["group_id"]
          },
          {
            foreignKeyName: "daily_questions_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "daily_questions_theme_fkey"
            columns: ["theme"]
            isOneToOne: false
            referencedRelation: "themes"
            referencedColumns: ["slug"]
          },
        ]
      }
      dev_seed_batches: {
        Row: {
          created_at: string
          created_by: string | null
          day_ids: string[]
          dm_thread_ids: string[]
          group_ids: string[]
          id: string
          stats: NonNullable<Json>
          user_ids: string[]
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          day_ids?: string[]
          dm_thread_ids?: string[]
          group_ids?: string[]
          id: string
          stats?: NonNullable<Json>
          user_ids?: string[]
        }
        Update: {
          created_at?: string
          created_by?: string | null
          day_ids?: string[]
          dm_thread_ids?: string[]
          group_ids?: string[]
          id?: string
          stats?: NonNullable<Json>
          user_ids?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "dev_seed_batches_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dev_seed_batches_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      dm_media: {
        Row: {
          dm_message_id: string
          duration_ms: number | null
          giphy_id: string | null
          height: number | null
          id: string
          kind: string
          mime: string
          name: string | null
          path: string | null
          poster_path: string | null
          preview_url: string | null
          size_bytes: number | null
          sort: number
          url: string | null
          width: number | null
        }
        ComputedFields: never
        Insert: {
          dm_message_id: string
          duration_ms?: number | null
          giphy_id?: string | null
          height?: number | null
          id?: string
          kind?: string
          mime?: string
          name?: string | null
          path?: string | null
          poster_path?: string | null
          preview_url?: string | null
          size_bytes?: number | null
          sort?: number
          url?: string | null
          width?: number | null
        }
        Update: {
          dm_message_id?: string
          duration_ms?: number | null
          giphy_id?: string | null
          height?: number | null
          id?: string
          kind?: string
          mime?: string
          name?: string | null
          path?: string | null
          poster_path?: string | null
          preview_url?: string | null
          size_bytes?: number | null
          sort?: number
          url?: string | null
          width?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "dm_media_dm_message_id_fkey"
            columns: ["dm_message_id"]
            isOneToOne: false
            referencedRelation: "dm_messages"
            referencedColumns: ["id"]
          },
        ]
      }
      dm_messages: {
        Row: {
          body: string
          created_at: string
          deleted_at: string | null
          edited_at: string | null
          hidden_at: string | null
          id: string
          quote_snapshot: Json | null
          quoted_message_id: string | null
          reply_snapshot: Json | null
          reply_to_id: string | null
          sender_id: string | null
          thread_id: string
        }
        ComputedFields: never
        Insert: {
          body?: string
          created_at?: string
          deleted_at?: string | null
          edited_at?: string | null
          hidden_at?: string | null
          id?: string
          quote_snapshot?: Json | null
          quoted_message_id?: string | null
          reply_snapshot?: Json | null
          reply_to_id?: string | null
          sender_id?: string | null
          thread_id: string
        }
        Update: {
          body?: string
          created_at?: string
          deleted_at?: string | null
          edited_at?: string | null
          hidden_at?: string | null
          id?: string
          quote_snapshot?: Json | null
          quoted_message_id?: string | null
          reply_snapshot?: Json | null
          reply_to_id?: string | null
          sender_id?: string | null
          thread_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "dm_messages_quoted_message_id_fkey"
            columns: ["quoted_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dm_messages_reply_to_id_fkey"
            columns: ["reply_to_id"]
            isOneToOne: false
            referencedRelation: "dm_messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dm_messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dm_messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dm_messages_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "dm_threads"
            referencedColumns: ["id"]
          },
        ]
      }
      dm_participants: {
        Row: {
          accepted_at: string | null
          hidden: boolean
          last_read_at: string | null
          muted: boolean
          thread_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          hidden?: boolean
          last_read_at?: string | null
          muted?: boolean
          thread_id: string
          user_id: string
        }
        Update: {
          accepted_at?: string | null
          hidden?: boolean
          last_read_at?: string | null
          muted?: boolean
          thread_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "dm_participants_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "dm_threads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dm_participants_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dm_participants_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      dm_reactions: {
        Row: {
          created_at: string
          dm_message_id: string
          emoji: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          dm_message_id: string
          emoji: string
          user_id: string
        }
        Update: {
          created_at?: string
          dm_message_id?: string
          emoji?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "dm_reactions_dm_message_id_fkey"
            columns: ["dm_message_id"]
            isOneToOne: false
            referencedRelation: "dm_messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dm_reactions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dm_reactions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      dm_threads: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          is_official: boolean
          last_message_at: string
          status: string
          user_a: string
          user_b: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          is_official?: boolean
          last_message_at?: string
          status?: string
          user_a: string
          user_b: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          is_official?: boolean
          last_message_at?: string
          status?: string
          user_a?: string
          user_b?: string
        }
        Relationships: [
          {
            foreignKeyName: "dm_threads_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dm_threads_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dm_threads_user_a_fkey"
            columns: ["user_a"]
            isOneToOne: false
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dm_threads_user_a_fkey"
            columns: ["user_a"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dm_threads_user_b_fkey"
            columns: ["user_b"]
            isOneToOne: false
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dm_threads_user_b_fkey"
            columns: ["user_b"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      eavesdrops: {
        Row: {
          alerts: boolean
          created_at: string
          group_id: string
          in_tldr: boolean
          user_id: string
        }
        ComputedFields: never
        Insert: {
          alerts?: boolean
          created_at?: string
          group_id: string
          in_tldr?: boolean
          user_id: string
        }
        Update: {
          alerts?: boolean
          created_at?: string
          group_id?: string
          in_tldr?: boolean
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "eavesdrops_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "group_stats"
            referencedColumns: ["group_id"]
          },
          {
            foreignKeyName: "eavesdrops_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "eavesdrops_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "eavesdrops_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      group_recaps: {
        Row: {
          created_at: string
          group_id: string
          id: string
          stats: NonNullable<Json>
          week_start: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          group_id: string
          id?: string
          stats: NonNullable<Json>
          week_start: string
        }
        Update: {
          created_at?: string
          group_id?: string
          id?: string
          stats?: NonNullable<Json>
          week_start?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_recaps_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "group_stats"
            referencedColumns: ["group_id"]
          },
          {
            foreignKeyName: "group_recaps_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
        ]
      }
      group_split_proposals: {
        Row: {
          band_id: string
          created_at: string
          id: string
          plan: NonNullable<Json>
          resolved_at: string | null
          source_group_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          band_id: string
          created_at?: string
          id?: string
          plan: NonNullable<Json>
          resolved_at?: string | null
          source_group_id: string
          status?: string
        }
        Update: {
          band_id?: string
          created_at?: string
          id?: string
          plan?: NonNullable<Json>
          resolved_at?: string | null
          source_group_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_split_proposals_band_id_fkey"
            columns: ["band_id"]
            isOneToOne: false
            referencedRelation: "bands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_split_proposals_source_group_id_fkey"
            columns: ["source_group_id"]
            isOneToOne: false
            referencedRelation: "group_stats"
            referencedColumns: ["group_id"]
          },
          {
            foreignKeyName: "group_split_proposals_source_group_id_fkey"
            columns: ["source_group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
        ]
      }
      groups: {
        Row: {
          band_id: string
          category: string | null
          cohort: number
          created_at: string
          dev_mock: boolean
          id: string
          kind: string
          opened_at: string | null
          parent_group_id: string | null
          split_at: string | null
          status: string
          timezone: string
        }
        ComputedFields: never
        Insert: {
          band_id: string
          category?: string | null
          cohort?: number
          created_at?: string
          dev_mock?: boolean
          id?: string
          kind?: string
          opened_at?: string | null
          parent_group_id?: string | null
          split_at?: string | null
          status?: string
          timezone?: string
        }
        Update: {
          band_id?: string
          category?: string | null
          cohort?: number
          created_at?: string
          dev_mock?: boolean
          id?: string
          kind?: string
          opened_at?: string | null
          parent_group_id?: string | null
          split_at?: string | null
          status?: string
          timezone?: string
        }
        Relationships: [
          {
            foreignKeyName: "groups_band_id_fkey"
            columns: ["band_id"]
            isOneToOne: false
            referencedRelation: "bands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "groups_category_fkey"
            columns: ["category"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["slug"]
          },
          {
            foreignKeyName: "groups_parent_group_id_fkey"
            columns: ["parent_group_id"]
            isOneToOne: false
            referencedRelation: "group_stats"
            referencedColumns: ["group_id"]
          },
          {
            foreignKeyName: "groups_parent_group_id_fkey"
            columns: ["parent_group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
        ]
      }
      invite_codes: {
        Row: {
          code: string
          created_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          user_id: string
        }
        Update: {
          code?: string
          created_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "invite_codes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invite_codes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      invite_redemptions: {
        Row: {
          code: string
          credits_granted: number
          id: string
          invitee_id: string
          inviter_id: string
          joined_at: string | null
          redeemed_at: string
        }
        ComputedFields: never
        Insert: {
          code: string
          credits_granted?: number
          id?: string
          invitee_id: string
          inviter_id: string
          joined_at?: string | null
          redeemed_at?: string
        }
        Update: {
          code?: string
          credits_granted?: number
          id?: string
          invitee_id?: string
          inviter_id?: string
          joined_at?: string | null
          redeemed_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "invite_redemptions_code_fkey"
            columns: ["code"]
            isOneToOne: false
            referencedRelation: "invite_codes"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "invite_redemptions_invitee_id_fkey"
            columns: ["invitee_id"]
            isOneToOne: true
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invite_redemptions_invitee_id_fkey"
            columns: ["invitee_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invite_redemptions_inviter_id_fkey"
            columns: ["inviter_id"]
            isOneToOne: false
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invite_redemptions_inviter_id_fkey"
            columns: ["inviter_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      memberships: {
        Row: {
          group_id: string
          is_primary: boolean
          joined_at: string
          last_digest_at: string | null
          last_read_at: string | null
          left_at: string | null
          left_reason: string | null
          muted: boolean
          notify_mode: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          group_id: string
          is_primary?: boolean
          joined_at?: string
          last_digest_at?: string | null
          last_read_at?: string | null
          left_at?: string | null
          left_reason?: string | null
          muted?: boolean
          notify_mode?: string | null
          user_id: string
        }
        Update: {
          group_id?: string
          is_primary?: boolean
          joined_at?: string
          last_digest_at?: string | null
          last_read_at?: string | null
          left_at?: string | null
          left_reason?: string | null
          muted?: boolean
          notify_mode?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "memberships_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "group_stats"
            referencedColumns: ["group_id"]
          },
          {
            foreignKeyName: "memberships_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "memberships_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "memberships_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      message_embeddings: {
        Row: {
          created_at: string
          embedding: string
          message_id: string
          model: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          embedding: string
          message_id: string
          model: string
        }
        Update: {
          created_at?: string
          embedding?: string
          message_id?: string
          model?: string
        }
        Relationships: [
          {
            foreignKeyName: "message_embeddings_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: true
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
        ]
      }
      message_media: {
        Row: {
          duration_ms: number | null
          giphy_id: string | null
          height: number | null
          id: string
          kind: string
          message_id: string
          mime: string
          name: string | null
          path: string | null
          poster_path: string | null
          preview_url: string | null
          size_bytes: number | null
          sort: number
          url: string | null
          width: number | null
        }
        ComputedFields: never
        Insert: {
          duration_ms?: number | null
          giphy_id?: string | null
          height?: number | null
          id?: string
          kind?: string
          message_id: string
          mime?: string
          name?: string | null
          path?: string | null
          poster_path?: string | null
          preview_url?: string | null
          size_bytes?: number | null
          sort?: number
          url?: string | null
          width?: number | null
        }
        Update: {
          duration_ms?: number | null
          giphy_id?: string | null
          height?: number | null
          id?: string
          kind?: string
          message_id?: string
          mime?: string
          name?: string | null
          path?: string | null
          poster_path?: string | null
          preview_url?: string | null
          size_bytes?: number | null
          sort?: number
          url?: string | null
          width?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "message_media_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
        ]
      }
      message_themes: {
        Row: {
          confidence: number | null
          created_at: string
          message_id: string
          subtopic: string | null
          theme: string
        }
        ComputedFields: never
        Insert: {
          confidence?: number | null
          created_at?: string
          message_id: string
          subtopic?: string | null
          theme: string
        }
        Update: {
          confidence?: number | null
          created_at?: string
          message_id?: string
          subtopic?: string | null
          theme?: string
        }
        Relationships: [
          {
            foreignKeyName: "message_themes_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_themes_theme_fkey"
            columns: ["theme"]
            isOneToOne: false
            referencedRelation: "themes"
            referencedColumns: ["slug"]
          },
        ]
      }
      messages: {
        Row: {
          also_in_group: boolean
          answered_late: boolean
          author_id: string | null
          body: string
          created_at: string
          day_question_id: string
          deleted_at: string | null
          edited_at: string | null
          group_id: string
          hidden_at: string | null
          hidden_by: string | null
          id: string
          kind: string
          parent_id: string | null
          quoted_message_id: string | null
        }
        ComputedFields: never
        Insert: {
          also_in_group?: boolean
          answered_late?: boolean
          author_id?: string | null
          body?: string
          created_at?: string
          day_question_id: string
          deleted_at?: string | null
          edited_at?: string | null
          group_id: string
          hidden_at?: string | null
          hidden_by?: string | null
          id?: string
          kind: string
          parent_id?: string | null
          quoted_message_id?: string | null
        }
        Update: {
          also_in_group?: boolean
          answered_late?: boolean
          author_id?: string | null
          body?: string
          created_at?: string
          day_question_id?: string
          deleted_at?: string | null
          edited_at?: string | null
          group_id?: string
          hidden_at?: string | null
          hidden_by?: string | null
          id?: string
          kind?: string
          parent_id?: string | null
          quoted_message_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "messages_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_day_question_id_fkey"
            columns: ["day_question_id"]
            isOneToOne: false
            referencedRelation: "daily_questions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "group_stats"
            referencedColumns: ["group_id"]
          },
          {
            foreignKeyName: "messages_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_hidden_by_fkey"
            columns: ["hidden_by"]
            isOneToOne: false
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_hidden_by_fkey"
            columns: ["hidden_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_quoted_message_id_fkey"
            columns: ["quoted_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
        ]
      }
      moderation_actions: {
        Row: {
          action: string
          admin_id: string | null
          created_at: string
          id: string
          note: string | null
          report_id: string | null
          target_id: string
          target_type: string
        }
        ComputedFields: never
        Insert: {
          action: string
          admin_id?: string | null
          created_at?: string
          id?: string
          note?: string | null
          report_id?: string | null
          target_id: string
          target_type: string
        }
        Update: {
          action?: string
          admin_id?: string | null
          created_at?: string
          id?: string
          note?: string | null
          report_id?: string | null
          target_id?: string
          target_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "moderation_actions_admin_id_fkey"
            columns: ["admin_id"]
            isOneToOne: false
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "moderation_actions_admin_id_fkey"
            columns: ["admin_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "moderation_actions_report_id_fkey"
            columns: ["report_id"]
            isOneToOne: false
            referencedRelation: "reports"
            referencedColumns: ["id"]
          },
        ]
      }
      peek_credit_ledger: {
        Row: {
          created_at: string
          delta: number
          id: string
          invite_redemption_id: string | null
          peek_id: string | null
          reason: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          delta: number
          id?: string
          invite_redemption_id?: string | null
          peek_id?: string | null
          reason: string
          user_id: string
        }
        Update: {
          created_at?: string
          delta?: number
          id?: string
          invite_redemption_id?: string | null
          peek_id?: string | null
          reason?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "peek_credit_ledger_peek_id_fkey"
            columns: ["peek_id"]
            isOneToOne: false
            referencedRelation: "peeks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "peek_credit_ledger_redemption_fkey"
            columns: ["invite_redemption_id"]
            isOneToOne: false
            referencedRelation: "invite_redemptions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "peek_credit_ledger_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "peek_credit_ledger_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      peek_pool_answer_months: {
        Row: {
          amount_cents: number
          could_cents: number
          eavesdrops: number
          eligible_units: number
          group_id: string
          message_id: string
          month: string
          reads: number
          units: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          could_cents: number
          eavesdrops: number
          eligible_units: number
          group_id: string
          message_id: string
          month: string
          reads: number
          units: number
          user_id: string
        }
        Update: {
          amount_cents?: number
          could_cents?: number
          eavesdrops?: number
          eligible_units?: number
          group_id?: string
          message_id?: string
          month?: string
          reads?: number
          units?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "peek_pool_answer_months_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "group_stats"
            referencedColumns: ["group_id"]
          },
          {
            foreignKeyName: "peek_pool_answer_months_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "peek_pool_answer_months_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "peek_pool_answer_months_month_fkey"
            columns: ["month"]
            isOneToOne: false
            referencedRelation: "peek_pool_months"
            referencedColumns: ["month"]
          },
          {
            foreignKeyName: "peek_pool_answer_months_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "peek_pool_answer_months_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      peek_pool_boosts: {
        Row: {
          amount_cents: number
          created_at: string
          created_by: string | null
          group_id: string | null
          id: string
          month: string
          note: string | null
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          created_at?: string
          created_by?: string | null
          group_id?: string | null
          id?: string
          month: string
          note?: string | null
        }
        Update: {
          amount_cents?: number
          created_at?: string
          created_by?: string | null
          group_id?: string | null
          id?: string
          month?: string
          note?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "peek_pool_boosts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "peek_pool_boosts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "peek_pool_boosts_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "group_stats"
            referencedColumns: ["group_id"]
          },
          {
            foreignKeyName: "peek_pool_boosts_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
        ]
      }
      peek_pool_earnings: {
        Row: {
          amount_cents: number
          created_at: string
          eligible_units: number
          group_id: string
          id: string
          month: string
          paid_at: string | null
          payout_id: string | null
          pool_cents: number
          status: string
          units: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          created_at?: string
          eligible_units: number
          group_id: string
          id?: string
          month: string
          paid_at?: string | null
          payout_id?: string | null
          pool_cents: number
          status?: string
          units: number
          user_id: string
        }
        Update: {
          amount_cents?: number
          created_at?: string
          eligible_units?: number
          group_id?: string
          id?: string
          month?: string
          paid_at?: string | null
          payout_id?: string | null
          pool_cents?: number
          status?: string
          units?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "peek_pool_earnings_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "group_stats"
            referencedColumns: ["group_id"]
          },
          {
            foreignKeyName: "peek_pool_earnings_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "peek_pool_earnings_month_fkey"
            columns: ["month"]
            isOneToOne: false
            referencedRelation: "peek_pool_months"
            referencedColumns: ["month"]
          },
          {
            foreignKeyName: "peek_pool_earnings_payout_id_fkey"
            columns: ["payout_id"]
            isOneToOne: false
            referencedRelation: "bounty_payouts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "peek_pool_earnings_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "peek_pool_earnings_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      peek_pool_group_months: {
        Row: {
          boost_cents: number
          eavesdrop_reads: number
          eligible_units: number
          gross_cents: number
          group_id: string
          month: string
          peekers: number
          pool_cents: number
          reads: number
          units: number
        }
        ComputedFields: never
        Insert: {
          boost_cents: number
          eavesdrop_reads: number
          eligible_units: number
          gross_cents: number
          group_id: string
          month: string
          peekers: number
          pool_cents: number
          reads: number
          units: number
        }
        Update: {
          boost_cents?: number
          eavesdrop_reads?: number
          eligible_units?: number
          gross_cents?: number
          group_id?: string
          month?: string
          peekers?: number
          pool_cents?: number
          reads?: number
          units?: number
        }
        Relationships: [
          {
            foreignKeyName: "peek_pool_group_months_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "group_stats"
            referencedColumns: ["group_id"]
          },
          {
            foreignKeyName: "peek_pool_group_months_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "peek_pool_group_months_month_fkey"
            columns: ["month"]
            isOneToOne: false
            referencedRelation: "peek_pool_months"
            referencedColumns: ["month"]
          },
        ]
      }
      peek_pool_months: {
        Row: {
          closed_at: string
          closed_by: string | null
          earned_cents: number
          month: string
          pct: number
          pool_cents: number
        }
        ComputedFields: never
        Insert: {
          closed_at?: string
          closed_by?: string | null
          earned_cents?: number
          month: string
          pct: number
          pool_cents?: number
        }
        Update: {
          closed_at?: string
          closed_by?: string | null
          earned_cents?: number
          month?: string
          pct?: number
          pool_cents?: number
        }
        Relationships: [
          {
            foreignKeyName: "peek_pool_months_closed_by_fkey"
            columns: ["closed_by"]
            isOneToOne: false
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "peek_pool_months_closed_by_fkey"
            columns: ["closed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      peeks: {
        Row: {
          created_at: string
          eavesdrop: boolean
          group_id: string
          id: string
          question_date: string
          source: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          eavesdrop?: boolean
          group_id: string
          id?: string
          question_date: string
          source: string
          user_id: string
        }
        Update: {
          created_at?: string
          eavesdrop?: boolean
          group_id?: string
          id?: string
          question_date?: string
          source?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "peeks_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "group_stats"
            referencedColumns: ["group_id"]
          },
          {
            foreignKeyName: "peeks_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "peeks_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "peeks_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      poll_options: {
        Row: {
          added_by: string | null
          body: string
          created_at: string
          id: string
          poll_id: string
          sort: number
        }
        ComputedFields: never
        Insert: {
          added_by?: string | null
          body: string
          created_at?: string
          id?: string
          poll_id: string
          sort?: number
        }
        Update: {
          added_by?: string | null
          body?: string
          created_at?: string
          id?: string
          poll_id?: string
          sort?: number
        }
        Relationships: [
          {
            foreignKeyName: "poll_options_added_by_fkey"
            columns: ["added_by"]
            isOneToOne: false
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "poll_options_added_by_fkey"
            columns: ["added_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "poll_options_poll_id_fkey"
            columns: ["poll_id"]
            isOneToOne: false
            referencedRelation: "polls"
            referencedColumns: ["id"]
          },
        ]
      }
      poll_votes: {
        Row: {
          created_at: string
          option_id: string
          poll_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          option_id: string
          poll_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          option_id?: string
          poll_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "poll_votes_option_id_fkey"
            columns: ["option_id"]
            isOneToOne: false
            referencedRelation: "poll_options"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "poll_votes_poll_id_fkey"
            columns: ["poll_id"]
            isOneToOne: false
            referencedRelation: "polls"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "poll_votes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "poll_votes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      polls: {
        Row: {
          allow_add_options: boolean
          allow_multiple: boolean
          author_id: string | null
          closed_at: string | null
          created_at: string
          ends_at: string | null
          group_id: string
          hide_voters: boolean
          id: string
          message_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          allow_add_options?: boolean
          allow_multiple?: boolean
          author_id?: string | null
          closed_at?: string | null
          created_at?: string
          ends_at?: string | null
          group_id: string
          hide_voters?: boolean
          id?: string
          message_id: string
          version?: number
        }
        Update: {
          allow_add_options?: boolean
          allow_multiple?: boolean
          author_id?: string | null
          closed_at?: string | null
          created_at?: string
          ends_at?: string | null
          group_id?: string
          hide_voters?: boolean
          id?: string
          message_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "polls_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "polls_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "polls_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "group_stats"
            referencedColumns: ["group_id"]
          },
          {
            foreignKeyName: "polls_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "polls_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: true
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          category: string
          category_2: string | null
          created_at: string
          icon_path: string | null
          id: string
          name: string
          one_liner: string
          updated_at: string
          url: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          category: string
          category_2?: string | null
          created_at?: string
          icon_path?: string | null
          id?: string
          name: string
          one_liner?: string
          updated_at?: string
          url?: string
          user_id: string
        }
        Update: {
          category?: string
          category_2?: string | null
          created_at?: string
          icon_path?: string | null
          id?: string
          name?: string
          one_liner?: string
          updated_at?: string
          url?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "products_category_2_fkey"
            columns: ["category_2"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["slug"]
          },
          {
            foreignKeyName: "products_category_fkey"
            columns: ["category"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["slug"]
          },
          {
            foreignKeyName: "products_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "products_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          access_granted_at: string | null
          ai_consent_at: string | null
          avatar_path: string | null
          banned_at: string | null
          bio: string
          created_at: string
          id: string
          is_admin: boolean
          is_official: boolean
          last_active_at: string | null
          name: string
          notification_prefs: NonNullable<Json>
          onboarded_at: string | null
          onboarding_step: string
          plan: string
          plan_expires_at: string | null
          primary_category: string | null
          show_exact_mrr: boolean
          socials: NonNullable<Json>
          terms_accepted_at: string | null
          timezone: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          access_granted_at?: string | null
          ai_consent_at?: string | null
          avatar_path?: string | null
          banned_at?: string | null
          bio?: string
          created_at?: string
          id: string
          is_admin?: boolean
          is_official?: boolean
          last_active_at?: string | null
          name?: string
          notification_prefs?: NonNullable<Json>
          onboarded_at?: string | null
          onboarding_step?: string
          plan?: string
          plan_expires_at?: string | null
          primary_category?: string | null
          show_exact_mrr?: boolean
          socials?: NonNullable<Json>
          terms_accepted_at?: string | null
          timezone?: string
          updated_at?: string
        }
        Update: {
          access_granted_at?: string | null
          ai_consent_at?: string | null
          avatar_path?: string | null
          banned_at?: string | null
          bio?: string
          created_at?: string
          id?: string
          is_admin?: boolean
          is_official?: boolean
          last_active_at?: string | null
          name?: string
          notification_prefs?: NonNullable<Json>
          onboarded_at?: string | null
          onboarding_step?: string
          plan?: string
          plan_expires_at?: string | null
          primary_category?: string | null
          show_exact_mrr?: boolean
          socials?: NonNullable<Json>
          terms_accepted_at?: string | null
          timezone?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_primary_category_fkey"
            columns: ["primary_category"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["slug"]
          },
        ]
      }
      question_bank: {
        Row: {
          active: boolean
          categories: string[] | null
          id: string
          max_band: string | null
          min_band: string | null
          text: string
          theme: string
          used_count: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          categories?: string[] | null
          id?: string
          max_band?: string | null
          min_band?: string | null
          text: string
          theme: string
          used_count?: number
        }
        Update: {
          active?: boolean
          categories?: string[] | null
          id?: string
          max_band?: string | null
          min_band?: string | null
          text?: string
          theme?: string
          used_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "question_bank_max_band_fkey"
            columns: ["max_band"]
            isOneToOne: false
            referencedRelation: "bands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "question_bank_min_band_fkey"
            columns: ["min_band"]
            isOneToOne: false
            referencedRelation: "bands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "question_bank_theme_fkey"
            columns: ["theme"]
            isOneToOne: false
            referencedRelation: "themes"
            referencedColumns: ["slug"]
          },
        ]
      }
      question_candidates: {
        Row: {
          ai_rank: number | null
          ai_rationale: string | null
          ai_run_id: string | null
          author_user_id: string | null
          carried_from: string | null
          carry_over: boolean
          created_at: string
          for_date: string
          group_id: string
          hidden_at: string | null
          id: string
          pinned: boolean
          source: string
          status: string
          text: string
          theme: string | null
        }
        ComputedFields: never
        Insert: {
          ai_rank?: number | null
          ai_rationale?: string | null
          ai_run_id?: string | null
          author_user_id?: string | null
          carried_from?: string | null
          carry_over?: boolean
          created_at?: string
          for_date: string
          group_id: string
          hidden_at?: string | null
          id?: string
          pinned?: boolean
          source: string
          status?: string
          text: string
          theme?: string | null
        }
        Update: {
          ai_rank?: number | null
          ai_rationale?: string | null
          ai_run_id?: string | null
          author_user_id?: string | null
          carried_from?: string | null
          carry_over?: boolean
          created_at?: string
          for_date?: string
          group_id?: string
          hidden_at?: string | null
          id?: string
          pinned?: boolean
          source?: string
          status?: string
          text?: string
          theme?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "question_candidates_author_user_id_fkey"
            columns: ["author_user_id"]
            isOneToOne: false
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "question_candidates_author_user_id_fkey"
            columns: ["author_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "question_candidates_carried_from_fkey"
            columns: ["carried_from"]
            isOneToOne: false
            referencedRelation: "question_candidates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "question_candidates_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "group_stats"
            referencedColumns: ["group_id"]
          },
          {
            foreignKeyName: "question_candidates_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "question_candidates_theme_fkey"
            columns: ["theme"]
            isOneToOne: false
            referencedRelation: "themes"
            referencedColumns: ["slug"]
          },
        ]
      }
      question_embeddings: {
        Row: {
          created_at: string
          daily_question_id: string
          embedding: string
          model: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          daily_question_id: string
          embedding: string
          model: string
        }
        Update: {
          created_at?: string
          daily_question_id?: string
          embedding?: string
          model?: string
        }
        Relationships: [
          {
            foreignKeyName: "question_embeddings_daily_question_id_fkey"
            columns: ["daily_question_id"]
            isOneToOne: true
            referencedRelation: "daily_questions"
            referencedColumns: ["id"]
          },
        ]
      }
      question_votes: {
        Row: {
          candidate_id: string
          created_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          candidate_id: string
          created_at?: string
          user_id: string
        }
        Update: {
          candidate_id?: string
          created_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "question_votes_candidate_id_fkey"
            columns: ["candidate_id"]
            isOneToOne: false
            referencedRelation: "question_candidates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "question_votes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "question_votes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      reactions: {
        Row: {
          created_at: string
          emoji: string
          message_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          emoji: string
          message_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          emoji?: string
          message_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reactions_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reactions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reactions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      reports: {
        Row: {
          action: string | null
          created_at: string
          id: string
          note: string | null
          reason: string
          reporter_id: string | null
          resolved_at: string | null
          resolved_by: string | null
          status: string
          subject_user_id: string | null
          target_id: string
          target_type: string
        }
        ComputedFields: never
        Insert: {
          action?: string | null
          created_at?: string
          id?: string
          note?: string | null
          reason: string
          reporter_id?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          subject_user_id?: string | null
          target_id: string
          target_type: string
        }
        Update: {
          action?: string | null
          created_at?: string
          id?: string
          note?: string | null
          reason?: string
          reporter_id?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          subject_user_id?: string | null
          target_id?: string
          target_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "reports_reporter_id_fkey"
            columns: ["reporter_id"]
            isOneToOne: false
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reports_reporter_id_fkey"
            columns: ["reporter_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reports_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reports_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reports_subject_user_id_fkey"
            columns: ["subject_user_id"]
            isOneToOne: false
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reports_subject_user_id_fkey"
            columns: ["subject_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      revenue_checks: {
        Row: {
          band_id: string | null
          checked_at: string
          id: string
          mrr_cents: number | null
          provider: string
          sales_30d_cents: number | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          band_id?: string | null
          checked_at?: string
          id?: string
          mrr_cents?: number | null
          provider: string
          sales_30d_cents?: number | null
          user_id: string
        }
        Update: {
          band_id?: string | null
          checked_at?: string
          id?: string
          mrr_cents?: number | null
          provider?: string
          sales_30d_cents?: number | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "revenue_checks_band_id_fkey"
            columns: ["band_id"]
            isOneToOne: false
            referencedRelation: "bands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "revenue_checks_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "revenue_checks_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      revenue_connections: {
        Row: {
          band_change: Json | null
          band_id: string | null
          below_band_since: string | null
          commits_90d: number | null
          error: string | null
          github_login: string | null
          grace_until: string | null
          is_fixture: boolean
          last_checked_at: string | null
          mrr_cents: number | null
          provider: string
          rc_project_id: string | null
          sales_30d_cents: number | null
          status: string
          subscriptions: number | null
          updated_at: string
          user_id: string
          verified_at: string | null
        }
        ComputedFields: never
        Insert: {
          band_change?: Json | null
          band_id?: string | null
          below_band_since?: string | null
          commits_90d?: number | null
          error?: string | null
          github_login?: string | null
          grace_until?: string | null
          is_fixture?: boolean
          last_checked_at?: string | null
          mrr_cents?: number | null
          provider: string
          rc_project_id?: string | null
          sales_30d_cents?: number | null
          status?: string
          subscriptions?: number | null
          updated_at?: string
          user_id: string
          verified_at?: string | null
        }
        Update: {
          band_change?: Json | null
          band_id?: string | null
          below_band_since?: string | null
          commits_90d?: number | null
          error?: string | null
          github_login?: string | null
          grace_until?: string | null
          is_fixture?: boolean
          last_checked_at?: string | null
          mrr_cents?: number | null
          provider?: string
          rc_project_id?: string | null
          sales_30d_cents?: number | null
          status?: string
          subscriptions?: number | null
          updated_at?: string
          user_id?: string
          verified_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "revenue_connections_band_id_fkey"
            columns: ["band_id"]
            isOneToOne: false
            referencedRelation: "bands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "revenue_connections_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "revenue_connections_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      revenue_oauth_states: {
        Row: {
          created_at: string
          provider: string
          state: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          provider: string
          state: string
          user_id: string
        }
        Update: {
          created_at?: string
          provider?: string
          state?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "revenue_oauth_states_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "revenue_oauth_states_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      revenue_secrets: {
        Row: {
          payload: NonNullable<Json>
          provider: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          payload: NonNullable<Json>
          provider: string
          updated_at?: string
          user_id: string
        }
        Update: {
          payload?: NonNullable<Json>
          provider?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "revenue_secrets_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "revenue_secrets_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      theme_stats: {
        Row: {
          answer_count: number
          group_count: number
          hot: boolean
          insight: string | null
          period_end: string
          period_start: string
          theme: string
        }
        ComputedFields: never
        Insert: {
          answer_count?: number
          group_count?: number
          hot?: boolean
          insight?: string | null
          period_end: string
          period_start: string
          theme: string
        }
        Update: {
          answer_count?: number
          group_count?: number
          hot?: boolean
          insight?: string | null
          period_end?: string
          period_start?: string
          theme?: string
        }
        Relationships: [
          {
            foreignKeyName: "theme_stats_theme_fkey"
            columns: ["theme"]
            isOneToOne: false
            referencedRelation: "themes"
            referencedColumns: ["slug"]
          },
        ]
      }
      themes: {
        Row: {
          blurb: string
          color: string
          label: string
          slug: string
          sort: number
        }
        ComputedFields: never
        Insert: {
          blurb: string
          color: string
          label: string
          slug: string
          sort: number
        }
        Update: {
          blurb?: string
          color?: string
          label?: string
          slug?: string
          sort?: number
        }
        Relationships: []
      }
      tldr_asks: {
        Row: {
          answer: string | null
          citations: NonNullable<Json>
          conversation_id: string
          created_at: string
          id: string
          question: string
          suggestions: NonNullable<Json>
          user_id: string
        }
        ComputedFields: never
        Insert: {
          answer?: string | null
          citations?: NonNullable<Json>
          conversation_id: string
          created_at?: string
          id?: string
          question: string
          suggestions?: NonNullable<Json>
          user_id: string
        }
        Update: {
          answer?: string | null
          citations?: NonNullable<Json>
          conversation_id?: string
          created_at?: string
          id?: string
          question?: string
          suggestions?: NonNullable<Json>
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tldr_asks_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "tldr_conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tldr_asks_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tldr_asks_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      tldr_conversations: {
        Row: {
          created_at: string
          id: string
          title: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          title?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          title?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tldr_conversations_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tldr_conversations_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      tldr_items: {
        Row: {
          answer_count: number
          created_at: string
          daily_question_id: string | null
          excerpt: string | null
          group_id: string | null
          id: string
          kind: string
          message_id: string | null
          participant_mrr_cents: number
          period: string
          period_end: string
          period_start: string
          rank_score: number
          reply_count: number
          source_message_ids: string[]
          text: string
          theme: string | null
        }
        ComputedFields: never
        Insert: {
          answer_count?: number
          created_at?: string
          daily_question_id?: string | null
          excerpt?: string | null
          group_id?: string | null
          id?: string
          kind: string
          message_id?: string | null
          participant_mrr_cents?: number
          period: string
          period_end: string
          period_start: string
          rank_score?: number
          reply_count?: number
          source_message_ids?: string[]
          text: string
          theme?: string | null
        }
        Update: {
          answer_count?: number
          created_at?: string
          daily_question_id?: string | null
          excerpt?: string | null
          group_id?: string | null
          id?: string
          kind?: string
          message_id?: string | null
          participant_mrr_cents?: number
          period?: string
          period_end?: string
          period_start?: string
          rank_score?: number
          reply_count?: number
          source_message_ids?: string[]
          text?: string
          theme?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "tldr_items_daily_question_id_fkey"
            columns: ["daily_question_id"]
            isOneToOne: false
            referencedRelation: "daily_questions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tldr_items_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "group_stats"
            referencedColumns: ["group_id"]
          },
          {
            foreignKeyName: "tldr_items_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tldr_items_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tldr_items_theme_fkey"
            columns: ["theme"]
            isOneToOne: false
            referencedRelation: "themes"
            referencedColumns: ["slug"]
          },
        ]
      }
      user_blocks: {
        Row: {
          blocked_id: string
          blocker_id: string
          created_at: string
        }
        ComputedFields: never
        Insert: {
          blocked_id: string
          blocker_id: string
          created_at?: string
        }
        Update: {
          blocked_id?: string
          blocker_id?: string
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_blocks_blocked_id_fkey"
            columns: ["blocked_id"]
            isOneToOne: false
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_blocks_blocked_id_fkey"
            columns: ["blocked_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_blocks_blocker_id_fkey"
            columns: ["blocker_id"]
            isOneToOne: false
            referencedRelation: "profile_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_blocks_blocker_id_fkey"
            columns: ["blocker_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      group_stats: {
        Row: {
          answers_today: number | null
          combined_mrr_cents: number | null
          group_id: string | null
          label: string | null
          member_count: number | null
          peeks_today: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      profile_cards: {
        Row: {
          avatar_path: string | null
          band_id: string | null
          bio: string | null
          created_at: string | null
          exact_mrr_cents: number | null
          id: string | null
          is_official: boolean | null
          name: string | null
          primary_category: string | null
          product_category: string | null
          product_category_2: string | null
          product_icon_path: string | null
          product_name: string | null
          product_one_liner: string | null
          product_url: string | null
          revenue_provider: string | null
          socials: Json | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "products_category_2_fkey"
            columns: ["product_category_2"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["slug"]
          },
          {
            foreignKeyName: "products_category_fkey"
            columns: ["product_category"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["slug"]
          },
          {
            foreignKeyName: "profiles_primary_category_fkey"
            columns: ["primary_category"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["slug"]
          },
        ]
      }
    }
    Functions: {
      accept_bounty: {
        Args: { p_agree: boolean; p_bounty: string; p_show: boolean }
        Returns: Json
      }
      accept_dm: { Args: { p_thread: string }; Returns: undefined }
      accept_terms: { Args: Record<PropertyKey, never>; Returns: undefined }
      ack_band_change: { Args: Record<PropertyKey, never>; Returns: undefined }
      add_poll_option: {
        Args: { p_body: string; p_poll: string }
        Returns: string
      }
      admin_add_ai_candidates: {
        Args: { p_group: string; p_items: Json; p_run: string }
        Returns: number
      }
      admin_add_candidate: {
        Args: { p_group: string; p_pin?: boolean; p_text: string }
        Returns: string
      }
      admin_agent_context: { Args: { p_group: string }; Returns: Json }
      admin_agent_groups: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      admin_apply_split: { Args: { p_proposal: string }; Returns: Json }
      admin_ban_user: {
        Args: { p_note?: string; p_report?: string; p_user: string }
        Returns: undefined
      }
      admin_block_signals: { Args: { p_limit?: number }; Returns: Json }
      admin_bounties: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_bounty_claim: {
        Args: { p_action: string; p_claim: string; p_note?: string }
        Returns: undefined
      }
      admin_bounty_payouts_due: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_bounty_waitlist_queue: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_bounty_waitlist_result: {
        Args: { p_claim: string; p_on_waitlist: boolean; p_since: string }
        Returns: undefined
      }
      admin_claim_push_batch: { Args: { p_limit?: number }; Returns: Json }
      admin_dismiss_split: { Args: { p_proposal: string }; Returns: undefined }
      admin_due_rechecks: {
        Args: { p_limit?: number }
        Returns: {
          github_login: string
          provider: string
          rc_project_id: string
          secret: Json
          user_id: string
        }[]
      }
      admin_edit_question: {
        Args: { p_day: string; p_text: string }
        Returns: undefined
      }
      admin_groups: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_log_ai_run: {
        Args: {
          p_error?: string
          p_group: string
          p_input_tokens: number
          p_kind: string
          p_meta?: Json
          p_model: string
          p_output_tokens: number
          p_status: string
        }
        Returns: string
      }
      admin_mark_push: {
        Args: { p_id: string; p_reason?: string; p_status: string }
        Returns: undefined
      }
      admin_moderation_log: { Args: { p_limit?: number }; Returns: Json }
      admin_overview: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_payout_account: { Args: { p_user: string }; Returns: Json }
      admin_peek_pool: { Args: { p_month?: string }; Returns: Json }
      admin_peek_pool_boost: {
        Args: {
          p_cents: number
          p_group: string
          p_month: string
          p_note: string
        }
        Returns: string
      }
      admin_peek_pool_close: { Args: { p_month: string }; Returns: Json }
      admin_peek_pool_settings: {
        Args: { p_answers: number; p_enabled: boolean; p_pct: number }
        Returns: undefined
      }
      admin_profile_for_push: { Args: { p_user_id: string }; Returns: Json }
      admin_question_board: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_recheck_revenue: {
        Args: {
          p_commits_90d?: number
          p_error?: string
          p_mrr_cents?: number
          p_sales_30d_cents?: number
          p_subscriptions?: number
          p_user: string
        }
        Returns: Json
      }
      admin_record_bounty_payout: {
        Args: {
          p_amount: number
          p_claims: string[]
          p_earnings?: string[]
          p_error: string
          p_method: string
          p_transfer: string
          p_user: string
        }
        Returns: string
      }
      admin_record_revenue: {
        Args: {
          p_commits_90d?: number
          p_github_login?: string
          p_mrr_cents?: number
          p_provider: string
          p_rc_project_id?: string
          p_sales_30d_cents?: number
          p_secret?: Json
          p_subscriptions?: number
          p_user: string
        }
        Returns: Json
      }
      admin_record_subscription_event: {
        Args: {
          p_at: string
          p_net_cents?: number
          p_period_type?: string
          p_price_cents?: number
          p_product: string
          p_type: string
          p_user: string
        }
        Returns: undefined
      }
      admin_remove_from_group: {
        Args: {
          p_group: string
          p_note?: string
          p_report?: string
          p_user: string
        }
        Returns: undefined
      }
      admin_reports: {
        Args: { p_limit?: number; p_status?: string }
        Returns: Json
      }
      admin_resolve_report: {
        Args: { p_action: string; p_note?: string; p_report: string }
        Returns: undefined
      }
      admin_reverify_revenue: {
        Args: { p_note?: string; p_user: string }
        Returns: undefined
      }
      admin_run_splits: { Args: Record<PropertyKey, never>; Returns: number }
      admin_save_oauth_state: {
        Args: { p_provider: string; p_state: string; p_user: string }
        Returns: undefined
      }
      admin_scrub_user_content: { Args: { p_user: string }; Returns: Json }
      admin_set_hidden: {
        Args: {
          p_hidden: boolean
          p_id: string
          p_note?: string
          p_report?: string
          p_type: string
        }
        Returns: undefined
      }
      admin_set_payout_account: {
        Args: {
          p_account: string
          p_country: string
          p_details: boolean
          p_enabled: boolean
          p_user: string
        }
        Returns: undefined
      }
      admin_set_payout_status_by_account: {
        Args: {
          p_account: string
          p_country: string
          p_details: boolean
          p_enabled: boolean
        }
        Returns: undefined
      }
      admin_set_plan: {
        Args: { p_expires?: string; p_plan: string; p_user: string }
        Returns: string
      }
      admin_set_push_config: {
        Args: { p_secret: string; p_url: string }
        Returns: undefined
      }
      admin_take_oauth_state: { Args: { p_state: string }; Returns: Json }
      admin_tldr_hot: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_tldr_insight_inputs: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_tldr_save_embeddings: {
        Args: { p_model: string; p_rows: Json }
        Returns: number
      }
      admin_tldr_save_insights: { Args: { p_rows: Json }; Returns: number }
      admin_tldr_save_tags: { Args: { p_rows: Json }; Returns: number }
      admin_tldr_unembedded: { Args: { p_limit?: number }; Returns: Json }
      admin_tldr_untagged: { Args: { p_limit?: number }; Returns: Json }
      admin_unban_user: {
        Args: { p_note?: string; p_user: string }
        Returns: undefined
      }
      admin_update_candidate: {
        Args: { p_action: string; p_candidate: string; p_text?: string }
        Returns: undefined
      }
      admin_upsert_bounty: {
        Args: {
          p_band: string
          p_category: string
          p_ends_at: string
          p_id: string
          p_reward_cents: number
          p_slots: number
          p_status: string
        }
        Returns: string
      }
      admin_users: {
        Args: { p_limit?: number; p_query?: string }
        Returns: Json
      }
      answer_share: { Args: { p_id: string }; Returns: Json }
      answer_share_preview: { Args: { p_message: string }; Returns: Json }
      block_user: { Args: { p_user: string }; Returns: undefined }
      bounties_board: { Args: Record<PropertyKey, never>; Returns: Json }
      change_primary_category: { Args: { p_category: string }; Returns: Json }
      close_poll: { Args: { p_poll: string }; Returns: undefined }
      create_answer_share: {
        Args: { p_message: string; p_show_identity?: boolean }
        Returns: string
      }
      create_poll: {
        Args: {
          p_allow_add_options?: boolean
          p_allow_multiple?: boolean
          p_ends_at?: string
          p_group: string
          p_hide_voters?: boolean
          p_options: string[]
          p_question: string
        }
        Returns: string
      }
      crowned_users: {
        Args: { p_group?: string; p_ids: string[] }
        Returns: string[]
      }
      delete_dm: { Args: { p_message: string }; Returns: Json }
      delete_message: { Args: { p_message: string }; Returns: Json }
      dev_clear_my_answer_today: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      dev_mock_pending_group: { Args: { p_on: boolean }; Returns: Json }
      dev_peek_pool: { Args: { p_action: string }; Returns: Json }
      dev_reset_peeks: { Args: { p_credits?: number }; Returns: undefined }
      dev_set_my_plan: { Args: { p_plan: string }; Returns: undefined }
      disconnect_revenue: { Args: Record<PropertyKey, never>; Returns: string }
      edit_message: {
        Args: { p_body: string; p_message: string }
        Returns: undefined
      }
      group_days: {
        Args: { p_before?: string; p_group: string; p_limit?: number }
        Returns: Json
      }
      group_member_order: { Args: { p_group: string }; Returns: string[] }
      group_notify: { Args: { p_group: string }; Returns: Json }
      group_pool: { Args: { p_group: string }; Returns: Json }
      group_recap: { Args: { p_recap: string }; Returns: Json }
      group_recaps: { Args: { p_group: string }; Returns: Json }
      group_search: {
        Args: { p_group: string; p_query: string }
        Returns: Json
      }
      group_state: { Args: { p_group: string }; Returns: Json }
      invite_code_status: { Args: { p_code: string }; Returns: Json }
      join_category_group: { Args: { p_group: string }; Returns: undefined }
      joinable_groups: { Args: Record<PropertyKey, never>; Returns: Json }
      leave_group: { Args: { p_group: string }; Returns: undefined }
      me: { Args: Record<PropertyKey, never>; Returns: Json }
      my_band_change: { Args: Record<PropertyKey, never>; Returns: Json }
      my_bookmarks: { Args: Record<PropertyKey, never>; Returns: Json }
      my_bounties: { Args: Record<PropertyKey, never>; Returns: Json }
      my_earnings: { Args: Record<PropertyKey, never>; Returns: Json }
      my_eavesdrops: { Args: Record<PropertyKey, never>; Returns: Json }
      my_entitlements: { Args: Record<PropertyKey, never>; Returns: Json }
      my_groups: { Args: Record<PropertyKey, never>; Returns: Json }
      my_invites: { Args: Record<PropertyKey, never>; Returns: Json }
      my_ladder: { Args: Record<PropertyKey, never>; Returns: Json }
      my_pending_group: { Args: Record<PropertyKey, never>; Returns: Json }
      my_placement: { Args: Record<PropertyKey, never>; Returns: Json }
      my_threads: { Args: Record<PropertyKey, never>; Returns: Json }
      open_dm: { Args: { p_user: string }; Returns: string }
      open_jaryd_dm: { Args: Record<PropertyKey, never>; Returns: string }
      past_question_categories: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      past_questions: {
        Args: {
          p_category: string
          p_limit?: number
          p_offset?: number
          p_sort?: string
        }
        Returns: Json
      }
      peek_pool_answers: {
        Args: { p_group: string; p_month?: string }
        Returns: Json
      }
      peek_pool_history: {
        Args: { p_days?: number; p_group: string; p_mine?: boolean }
        Returns: Json
      }
      peek_pool_me: { Args: { p_group?: string }; Returns: Json }
      place_me: { Args: Record<PropertyKey, never>; Returns: Json }
      poll_results: { Args: { p_messages: string[] }; Returns: Json }
      post_answer: {
        Args: { p_body: string; p_day: string; p_media?: Json }
        Returns: string
      }
      post_message: {
        Args: {
          p_also_in_group?: boolean
          p_body: string
          p_group: string
          p_media?: Json
          p_parent?: string
          p_quoted?: string
        }
        Returns: string
      }
      profile_activity: { Args: { p_user: string }; Returns: Json }
      profile_questions: { Args: { p_user: string }; Returns: Json }
      question_queue: { Args: { p_group: string }; Returns: Json }
      react: { Args: { p_emoji: string; p_message: string }; Returns: boolean }
      react_dm: {
        Args: { p_emoji: string; p_message: string }
        Returns: boolean
      }
      redeem_invite: { Args: { p_code: string }; Returns: Json }
      rejoin_group: { Args: { p_group: string }; Returns: undefined }
      report: {
        Args: {
          p_note?: string
          p_reason: string
          p_target_id: string
          p_target_type: string
        }
        Returns: string
      }
      send_dm: {
        Args: {
          p_body: string
          p_media?: Json
          p_quoted?: string
          p_reply_to?: string
          p_thread: string
        }
        Returns: string
      }
      set_ai_consent: { Args: { p_consent: boolean }; Returns: undefined }
      set_bounty_visibility: {
        Args: { p_bounty: string; p_show: boolean }
        Returns: undefined
      }
      set_eavesdrop: {
        Args: { p_alerts?: boolean; p_group: string; p_on: boolean }
        Returns: Json
      }
      set_group_notify: {
        Args: { p_group: string; p_mode: string }
        Returns: undefined
      }
      start_peek: { Args: { p_date?: string; p_group: string }; Returns: Json }
      submit_question: {
        Args: { p_group: string; p_text: string }
        Returns: string
      }
      tldr_ask: {
        Args: { p_conversation?: string; p_question: string }
        Returns: Json
      }
      tldr_ask_finish: {
        Args: {
          p_answer: string
          p_conversation?: string
          p_message_ids: string[]
          p_question: string
        }
        Returns: Json
      }
      tldr_ask_prepare: {
        Args: {
          p_conversation?: string
          p_embedding?: string
          p_question: string
        }
        Returns: Json
      }
      tldr_feed: {
        Args: { p_period?: string; p_theme?: string }
        Returns: Json
      }
      tldr_search: { Args: { p_query: string }; Returns: Json }
      tldr_themes: { Args: { p_period?: string }; Returns: Json }
      tldr_usage: { Args: Record<PropertyKey, never>; Returns: Json }
      toggle_bookmark: { Args: { p_message: string }; Returns: boolean }
      touch_presence: { Args: { p_timezone?: string }; Returns: undefined }
      unblock_user: { Args: { p_user: string }; Returns: undefined }
      update_eavesdrop: {
        Args: { p_alerts?: boolean; p_group: string; p_in_tldr?: boolean }
        Returns: Json
      }
      vote_poll: {
        Args: { p_options: string[]; p_poll: string }
        Returns: Json
      }
      vote_question: { Args: { p_candidate: string }; Returns: Json }
      withdraw_question: { Args: { p_candidate: string }; Returns: undefined }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
