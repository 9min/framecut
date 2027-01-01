import { eqSchema } from './eq-schema.ts'
import { channelModes } from './audio-channels.ts'
import { fadeShapes } from './fades.ts'
import { blendModes } from './blends.ts'
import { z } from 'zod'
import { noteKinds, noteLimit, noteCount, repliesPerNote } from './notes.ts'
const scalar = z.number()
const angle = z.object({
  id: z.string(),
  delta: scalar,
  drift: z.object({ a: scalar, b: scalar, change: scalar }).optional(),
})
const turn = z.strictObject({
  prompt: z.string().trim().min(1).max(3000),
  answer: z.string().max(1600),
  disposition: z.enum(['applied', 'declined', 'answer']),
  revision: z.number().int().nonnegative(),
})
export type ChatTurn = z.infer<typeof turn>
export const agentInput = z.strictObject({
  prompt: z.string().trim().min(1).max(3000),
  history: z.array(turn).max(6).optional(),
  project: z.object({
    range: z.object({ a: scalar, b: scalar }).optional(),
    projectId: z.string(),
    partial: z
      .strictObject({
        mode: z.enum(['selected', 'range', 'nearby', 'frame']),
        window: z.strictObject({ a: scalar, b: scalar }).optional(),
        clips: scalar.int().nonnegative(),
        assets: scalar.int().nonnegative(),
        markers: scalar.int().nonnegative(),
      })
      .optional(),
    title: z.string(),
    fps: z.literal(30),
    ratio: z.string(),
    frames: scalar,
    head: scalar,
    selection: z.string(),
    selectedIds: z.array(z.string()).optional(),
    assets: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        frames: scalar,
        kind: z.string(),
        width: scalar,
        height: scalar,
        hasSound: z.boolean(),
        sourceColor: z.string().max(60).optional(),
        info: z
          .object({
            bytes: z.number().int().nonnegative(),
            containerBps: z.number().int().positive().optional(),
            videoCodec: z.string().max(40).optional(),
            estimatedFps: z.number().positive().optional(),
            unevenTiming: z.boolean().optional(),
            sampledFrames: z.number().int().positive().optional(),
            audioCodec: z.string().max(40).optional(),
            sampleRate: z.number().int().positive().optional(),
            channels: z.number().int().positive().optional(),
          })
          .optional(),
      }),
    ),
    colorPresets: z
      .array(
        z.object({
          name: z.string().max(60),
          values: z.object({
            brightness: scalar,
            contrast: scalar,
            saturation: scalar,
            temperature: scalar,
            tint: scalar,
            exposure: scalar,
            highlights: scalar,
            shadows: scalar,
          }),
          lut: z.object({ look: z.string(), amount: scalar }).optional(),
        }),
      )
      .max(100)
      .optional(),
    looks: z.array(z.object({ id: z.string(), name: z.string(), size: scalar })).optional(),
    tracks: z
      .object({
        order: z.array(z.string()),
        names: z.record(z.string(), z.string()),
        sync: z.record(z.string(), z.object({ ripple: z.boolean(), insert: z.boolean() })).optional(),
      })
      .optional(),
    sequences: z
      .array(z.object({ id: z.string(), name: z.string(), frames: scalar, count: scalar }))
      .optional(),
    path: z.array(z.string()).optional(),
    clips: z.array(
      z.object({
        id: z.string(),
        lane: z.string(),
        group: z.string().optional(),
        disabled: z.boolean().optional(),
        color: z.string().optional(),
        start: scalar,
        len: scalar,
        offset: scalar,
        grade: z
          .object({
            look: z.string().optional(),
            amount: scalar.optional(),
            pixelSize: scalar.optional(),
            feather: scalar.optional(),
            invertMask: z.boolean().optional(),
            matte: z.string().optional(),
            gradient: z
              .object({
                kind: z.enum(['linear', 'radial']),
                x1: scalar,
                y1: scalar,
                x2: scalar,
                y2: scalar,
                hold: scalar,
                reverse: z.boolean(),
                keys: z
                  .array(
                    z.object({ frame: scalar, x1: scalar, y1: scalar, x2: scalar, y2: scalar, hold: scalar }),
                  )
                  .min(1)
                  .max(512)
                  .optional(),
              })
              .optional(),
            polygon: z
              .array(z.object({ x: scalar, y: scalar }))
              .min(3)
              .max(64)
              .optional(),
            chroma: z.object({ color: z.string(), tolerance: scalar, softness: scalar }).optional(),
            crop: z.object({ left: scalar, right: scalar, top: scalar, bottom: scalar }).optional(),
          })
          .optional(),
        style: z
          .object({
            color: z.string(),
            box: z.string(),
            opacity: scalar,
            outline: scalar,
            weight: z.string(),
            align: z.string(),
            face: z.string(),
          })
          .optional(),
        exit: z.object({ kind: z.string(), frames: scalar, target: z.string() }).optional(),
        clock: z
          .object({
            lo: scalar,
            hi: scalar,
            duration: scalar,
            from: scalar,
            to: scalar,
            reverse: z.boolean(),
            manualRate: z.literal(true).optional(),
            preservePitch: z.boolean().optional(),
          })
          .optional(),
        sequence: z.string().optional(),
        adjustment: z.literal(true).optional(),
        asset: z.string(),
        gain: scalar,
        audioChannels: z.enum(channelModes).optional(),
        eq: eqSchema.optional(),
        volume: z.array(z.object({ frame: scalar, db: scalar })).optional(),
        text: z.string(),
        size: scalar,
        muted: z.boolean(),
        scale: scalar,
        x: scalar,
        y: scalar,
        angle: scalar,
        opacity: scalar,
        blend: z.enum(blendModes).optional(),
        brightness: scalar,
        saturation: scalar,
        temperature: scalar.optional(),
        tint: scalar.optional(),
        exposure: scalar.optional(),
        highlights: scalar.optional(),
        shadows: scalar.optional(),
        contrast: scalar,
        fadeIn: z.object({ a: scalar, b: scalar, curve: z.enum(fadeShapes).optional() }).optional(),
        fadeOut: z.object({ a: scalar, b: scalar, curve: z.enum(fadeShapes).optional() }).optional(),
        motion: z
          .array(
            z.object({
              frame: scalar,
              x: scalar,
              y: scalar,
              scale: scalar,
              angle: scalar,
              opacity: scalar,
              curve: z.string(),
            }),
          )
          .optional(),
        rig: z.array(angle).max(4).optional(),
        followAudio: z.boolean().optional(),
        pinnedMic: z.string().max(160).optional(),
        visual: angle.optional(),
      }),
    ),
    mixer: z
      .record(z.string(), z.object({ gain: scalar, balance: scalar, mute: z.boolean(), solo: z.boolean() }))
      .optional(),
    locks: z.record(z.string(), z.boolean()),
    muted: z.record(z.string(), z.boolean()),
    markers: z.array(scalar),
    notes: z
      .array(
        z.strictObject({
          id: z.string().max(128),
          frame: scalar,
          kind: z.enum(noteKinds),
          text: z.string().max(noteLimit),
          done: z.boolean(),
          displaced: z.literal(true).optional(),
          replies: z
            .array(z.strictObject({ id: z.string().max(128), text: z.string().max(noteLimit) }))
            .max(repliesPerNote)
            .optional(),
        }),
      )
      .max(noteCount)
      .optional(),
  }),
})
