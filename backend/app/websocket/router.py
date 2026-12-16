from __future__ import annotations

import asyncio

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from ..authentication.sessions import load_actor
from ..state import State
from .hub import Client

router = APIRouter()
RECHECK_SECONDS = 30


async def _pump(client: Client, state: State) -> None:
    """Send queued messages; regularly confirm that the session is still valid."""
    while True:
        try:
            text = await asyncio.wait_for(client.queue.get(), RECHECK_SECONDS)
        except TimeoutError:
            if client.actor is not None:
                fresh = await load_actor(state, client.socket)
                if fresh is None:
                    await client.socket.close(4401, "signed out")
                    return
                client.actor = fresh      # picks up changed permissions
            await client.socket.send_text('{"type":"ping"}')
            continue
        if text is None:
            await client.socket.close(4401 if client.actor else 1013)
            return
        await client.socket.send_text(text)


async def _serve(client: Client, group: set[Client], state: State) -> None:
    group.add(client)
    pump = asyncio.create_task(_pump(client, state))
    try:
        while True:                        # browsers have nothing to say; this only notices the close
            if len(await client.socket.receive_text()) > 64:
                break
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        group.discard(client)
        pump.cancel()


@router.websocket("/ws/admin")
async def admin_socket(socket: WebSocket) -> None:
    state: State = socket.app.state.redguard
    actor = await load_actor(state, socket) if socket.headers.get("origin") == state.settings.origin else None
    if actor is None:
        await socket.close(4401)
        return
    await socket.accept()
    await _serve(Client(socket, actor), state.hub.admins, state)


@router.websocket("/ws/public")
async def public_socket(socket: WebSocket) -> None:
    state: State = socket.app.state.redguard
    if socket.headers.get("origin") != state.settings.origin or len(state.hub.public) >= state.hub.MAX_PUBLIC:
        await socket.close(1013)
        return
    await socket.accept()
    await _serve(Client(socket, None), state.hub.public, state)
