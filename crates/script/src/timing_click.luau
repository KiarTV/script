-- timing_click: the "Timing click" block (ADR 0040). A marker sweeps over a bar; click so
-- it stops on the centre of the zone. Built from the public API only, so the sandbox, the
-- stop check and the budget apply as in any script.
local find_color, area, now, click, wait = find_color, area, now, click, wait
local remember, recall, running = remember, recall, running
local abs, max, min = math.abs, math.max, math.min

return function(o)
  local ma, za = area(o.marker_area), area(o.zone_area)
  local mark, zc, button = o.marker, o.zone, o.button
  -- Never so loose that the marker's colour passes for the zone's, or the other way round.
  local apart = max(abs(mark.r - zc.r), abs(mark.g - zc.g), abs(mark.b - zc.b))
  local tol = min(o.tolerance or 16, max(0, (apart - 1) // 2))
  -- How early to click (capture + game delay); learned after every click.
  local key = "timing" .. tostring(o.id or "")
  local lead = recall(key .. "_lead", 45)
  local learned = recall(key .. "_n", 0)

  local function marker()
    local k = find_color(mark, { area = ma, tolerance = tol })
    return k and k.x + k.w / 2
  end

  local z = find_color(zc, { area = za, tolerance = tol })
  if not z then return false end
  local x = marker()
  local centre, half = z.x + z.w / 2, z.w / 2
  -- A marker over the zone cuts it short: only trust a zone seen away from the marker.
  if not x or abs(x - centre) < half + 0.01 then return false end
  local zone = { x = z.x, y = za.y, w = z.w, h = za.h }

  local px, dir, ax, at0, n, speed, frame
  local stop_at = now() + 8000
  while running() and now() < stop_at do
    x = marker()
    if not x then return false end -- the bar is gone
    local t = now()
    if px and x ~= px then -- a new game frame
      local d = x > px and 1 or -1
      -- Speed and frame time over the whole pass, not frame to frame: frames come unevenly.
      if d ~= dir then
        dir, ax, at0, n = d, x, t, 0
      else
        n = n + 1
        if t - at0 >= 50 then speed, frame = abs(x - ax) / (t - at0), (t - at0) / n end
      end
      if speed then
        -- The game moves the marker and takes the click once a frame: aim at the next frame
        -- that lands on the zone. If none does this pass, wait for the next pass.
        local step = speed * frame
        local near = max(half, step * 0.3)
        for k = 0, 8 do
          local xk = x + dir * step * k
          if (xk - centre) * dir > near then break end -- past it
          local at = t + k * frame - lead -- when to click for frame k
          if at - t >= -5 and abs(xk - centre) <= near then
            if at - t < 20 then -- before we'd see another frame
              while now() < at do end -- wait() is too coarse for this
              click(nil, button)
              -- Learn: where was the marker when the game took the click (the zone changes)?
              local last, give_up = x, now() + 300
              while now() < give_up do
                if not find_color(zc, { area = zone, tolerance = tol }) then
                  local miss = (last + dir * speed * 8 - xk) * dir -- + late, - early
                  if abs(miss) < 0.04 then
                    -- Big steps at first, then small ones so one odd frame can't throw it.
                    local gain = learned < 4 and 0.5 or 0.15
                    remember(key .. "_lead", max(0, min(150, lead + miss / speed * gain)))
                    remember(key .. "_n", learned + 1)
                  end
                  break
                end
                local nx = marker()
                if nx and abs(nx - last) < 0.03 then last = nx end
              end
              wait(300)
              return true
            end
            break -- look again on the next frame
          end
        end
      end
    end
    px = x
  end
  return false
end
