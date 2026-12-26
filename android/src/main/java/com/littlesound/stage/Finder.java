package com.littlesound.stage;

import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/** Asks on the local network which computers are sharing a stage (see stage.py). */
final class Finder {
    private static final byte[] QUESTION = "little-sound?".getBytes(StandardCharsets.US_ASCII);
    private static final int PORT = 8750;

    private Finder() {}

    /** Takes about a second. `last` is the address used last time, or null. */
    static JSONArray look(String last) {
        JSONArray found = new JSONArray();
        try (DatagramSocket socket = new DatagramSocket()) {
            socket.setBroadcast(true);
            Set<InetAddress> to = new LinkedHashSet<>();
            if (last != null) to.add(InetAddress.getByName(last));
            to.add(InetAddress.getByName("255.255.255.255"));
            for (NetworkInterface net : Collections.list(NetworkInterface.getNetworkInterfaces()))
                if (net.isUp() && !net.isLoopback())
                    for (InterfaceAddress a : net.getInterfaceAddresses())
                        if (a.getBroadcast() != null) to.add(a.getBroadcast());
            for (InetAddress a : to) {
                try {
                    socket.send(new DatagramPacket(QUESTION, QUESTION.length, a, PORT));
                } catch (Exception e) {
                    // this network can't be reached: the others may be
                }
            }
            long end = System.currentTimeMillis() + 1000;
            Set<String> seen = new LinkedHashSet<>();
            byte[] room = new byte[512];
            while (true) {
                int left = (int) (end - System.currentTimeMillis());
                if (left <= 0) break;
                socket.setSoTimeout(left);
                DatagramPacket p = new DatagramPacket(room, room.length);
                socket.receive(p); // ends with an exception when the time is over
                try {
                    JSONObject said = new JSONObject(new String(p.getData(), 0, p.getLength(), StandardCharsets.UTF_8));
                    if (!"little-sound".equals(said.optString("app"))) continue;
                    String host = p.getAddress().getHostAddress() + ":" + said.getInt("port");
                    if (seen.add(host))
                        found.put(new JSONObject().put("host", host).put("id", said.optString("id")).put("name", said.optString("name")));
                } catch (org.json.JSONException e) {
                    // not for us
                }
            }
        } catch (Exception e) {
            // no network, or the time is over: what was found so far
        }
        return found;
    }
}
