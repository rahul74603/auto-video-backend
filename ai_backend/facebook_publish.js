"use strict";

/**
 * Facebook Page publisher — Reel + Story + normal Post, teeno.
 *
 * Eric ka faisla (2026-12-11): har video Facebook par Reel, Story aur
 * normal feed Post — teeno par jani chahiye. Pehle sirf Reel jaati thi
 * aur Page ke Posts section me kuch dikhta hi nahi tha.
 *
 * Har format alag try hota hai; ek fail ho to baaki nahi rukte.
 * Return hamesha asal result hota hai — { reel, story, post } jisme
 * har ek ya { id } hai ya { error }. Ye function kabhi throw nahi karta
 * aur kabhi jhoothi success nahi deta.
 *
 * Env: FB_PAGE_ID, FB_PAGE_TOKEN (Page token, pages_manage_posts)
 */

const fs = require("fs");
const axios = require("axios");

const GRAPH = "https://graph.facebook.com/v25.0";

function fbError(err) {
  const d = err && err.response && err.response.data;
  if (d && d.error) {
    return `${d.error.code || ""} ${d.error.message || ""}`.trim().slice(0, 300);
  }
  return String((err && err.message) || err).slice(0, 300);
}

// video_reels / video_stories dono ka resumable upload flow ek jaisa hai:
// start -> binary upload -> finish (PUBLISHED).
async function resumableUpload(pageId, token, edge, videoPath, finishParams) {
  const init = await axios.post(
    `${GRAPH}/${pageId}/${edge}`,
    { upload_phase: "start", access_token: token },
    { timeout: 30000 }
  );
  const videoId = init.data.video_id;
  const uploadUrl = init.data.upload_url;
  if (!videoId || !uploadUrl) {
    throw new Error(`${edge} start: video_id/upload_url nahi mila`);
  }

  const buf = fs.readFileSync(videoPath);
  await axios.post(uploadUrl, buf, {
    headers: {
      Authorization: `OAuth ${token}`,
      "Content-Type": "application/octet-stream",
      offset: "0",
      file_size: buf.length.toString(),
    },
    timeout: 300000,
    maxBodyLength: Infinity,
    maxContentLength: Infinity,
  });

  await axios.post(
    `${GRAPH}/${pageId}/${edge}`,
    {
      upload_phase: "finish",
      video_id: videoId,
      access_token: token,
      video_state: "PUBLISHED",
      ...finishParams,
    },
    { timeout: 60000 }
  );
  return videoId;
}

async function publishFacebookAll({ videoPath, description, link, message }) {
  const pageId = process.env.FB_PAGE_ID;
  const token = process.env.FB_PAGE_TOKEN;
  const result = { reel: null, story: null, post: null };

  if (!pageId || !token) {
    const e = "FB credentials missing (FB_PAGE_ID/FB_PAGE_TOKEN)";
    console.log("⚠️ " + e + " — Facebook skip.");
    result.reel = { error: e };
    result.story = { error: e };
    result.post = { error: e };
    return result;
  }

  // 1) Reel
  try {
    const id = await resumableUpload(pageId, token, "video_reels", videoPath, {
      description: description || "",
    });
    result.reel = { id };
    console.log("✅ Facebook Reel Live! ID: " + id);
  } catch (err) {
    result.reel = { error: fbError(err) };
    console.error("❌ Facebook Reel failed:", result.reel.error);
  }

  // 2) Story
  try {
    const id = await resumableUpload(pageId, token, "video_stories", videoPath, {});
    result.story = { id };
    console.log("✅ Facebook Story Live! ID: " + id);
  } catch (err) {
    result.story = { error: fbError(err) };
    console.error("❌ Facebook Story failed:", result.story.error);
  }

  // 3) Normal feed Post (Page ke Posts section me dikhega)
  try {
    const res = await axios.post(
      `${GRAPH}/${pageId}/feed`,
      {
        message: message || description || "",
        ...(link ? { link } : {}),
        access_token: token,
      },
      { timeout: 30000 }
    );
    if (!res.data || !res.data.id) {
      throw new Error("feed post: id nahi mila — " + JSON.stringify(res.data).slice(0, 200));
    }
    result.post = { id: res.data.id };
    console.log("✅ Facebook Post Live! ID: " + res.data.id);
  } catch (err) {
    result.post = { error: fbError(err) };
    console.error("❌ Facebook Post failed:", result.post.error);
  }

  return result;
}

// platformStatuses me likhne layak summary: completed (teeno) /
// partial (kuch) / failed (koi nahi), IDs aur errors ke saath.
function facebookStatusFields(result) {
  const ok = ["reel", "story", "post"].filter(
    (k) => result && result[k] && result[k].id
  ).length;
  return {
    facebook: ok === 3 ? "completed" : ok > 0 ? "partial" : "failed",
    facebookReelId: (result && result.reel && result.reel.id) || null,
    facebookStoryId: (result && result.story && result.story.id) || null,
    facebookPostId: (result && result.post && result.post.id) || null,
    facebookErrors: {
      reel: (result && result.reel && result.reel.error) || null,
      story: (result && result.story && result.story.error) || null,
      post: (result && result.post && result.post.error) || null,
    },
  };
}

module.exports = { publishFacebookAll, facebookStatusFields };
