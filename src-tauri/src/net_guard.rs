//! v1.8.0 E1: one check, for every place that reads from the network (the clip collections and the
//! favicons), of whether an address is out on the internet. Before this each place had its own
//! copy, and the copies had drifted (敵対的レビュー H-2).

use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};

/// An address on the public internet (not this computer, the local network or a special range).
pub fn is_public_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(ip) => is_public_ipv4(ip),
        IpAddr::V6(ip) => is_public_ipv6(ip),
    }
}

pub fn is_public_ipv4(ip: Ipv4Addr) -> bool {
    let [a, b, c, _] = ip.octets();
    !(a == 0
        || a == 10
        || a == 127
        || a >= 224
        || (a == 100 && (64..=127).contains(&b))
        || (a == 169 && b == 254)
        || (a == 172 && (16..=31).contains(&b))
        || (a == 192 && b == 0 && c == 0)
        || (a == 192 && b == 0 && c == 2)
        || (a == 192 && b == 88 && c == 99)
        || (a == 192 && b == 168)
        || (a == 198 && (b == 18 || b == 19))
        || (a == 198 && b == 51 && c == 100)
        || (a == 203 && b == 0 && c == 113)
        || ip.is_broadcast()
        || ip.is_documentation()
        || ip.is_link_local()
        || ip.is_loopback()
        || ip.is_multicast()
        || ip.is_private()
        || ip.is_unspecified())
}

fn embedded_ipv4(high: u16, low: u16) -> Ipv4Addr {
    Ipv4Addr::new((high >> 8) as u8, high as u8, (low >> 8) as u8, low as u8)
}

/// Only global unicast (2000::/3) counts, without the ranges that carry or reach an IPv4
/// address another way (6to4, Teredo, NAT64) or are kept for other uses.
pub fn is_public_ipv6(ip: Ipv6Addr) -> bool {
    if let Some(mapped) = ip.to_ipv4_mapped() {
        return is_public_ipv4(mapped);
    }
    let segments = ip.segments();
    // Not global unicast: loopback, unspecified, IPv4-compatible (::/96), IPv4-translated
    // (::ffff:0:0:0/96), discard (100::/64), unique local, link local, multicast and the rest.
    if (segments[0] & 0xe000) != 0x2000 {
        return false;
    }
    // 6to4 (2002::/16) reaches the IPv4 address in it; only a public one is allowed.
    if segments[0] == 0x2002 {
        return is_public_ipv4(embedded_ipv4(segments[1], segments[2]));
    }
    !(
        // Teredo (2001::/32), benchmarking (2001:2::/48), ORCHID (2001:10::/28, 2001:20::/28)
        (segments[0] == 0x2001
            && (segments[1] == 0
                || segments[1] == 2
                || (0x10..=0x2f).contains(&segments[1])
                || segments[1] == 0x0db8))
            // documentation (3fff::/20)
            || (segments[0] == 0x3fff && segments[1] < 0x1000)
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn local_and_special_addresses_are_not_public() {
        for blocked in [
            "0.0.0.0",
            "10.1.2.3",
            "100.64.0.1",
            "127.0.0.1",
            "169.254.1.1",
            "172.16.0.1",
            "192.0.0.8",
            "192.0.2.1",
            "192.168.1.1",
            "198.18.0.1",
            "198.51.100.1",
            "203.0.113.1",
            "224.0.0.1",
            "255.255.255.255",
            "::",
            "::1",
            "::a00:1",
            "::ffff:127.0.0.1",
            "::ffff:10.0.0.1",
            "::ffff:0:a00:1",
            "64:ff9b::a00:1",
            "64:ff9b:1::a00:1",
            "100::1",
            "fc00::1",
            "fd12::1",
            "fe80::1",
            "ff02::1",
            "2001::1",
            "2001:0:4136:e378:8000:63bf:3fff:fdd2",
            "2001:2::1",
            "2001:10::1",
            "2001:db8::1",
            "2002:7f00:1::1",
            "2002:c0a8:101::1",
            "3fff::1",
        ] {
            assert!(!is_public_ip(blocked.parse().unwrap()), "{blocked}");
        }
    }

    #[test]
    fn internet_addresses_are_public() {
        for public in [
            "8.8.8.8",
            "93.184.216.34",
            "::ffff:8.8.8.8",
            "2606:4700:4700::1111",
            "2400:cb00::1",
            "2002:808:808::1",
        ] {
            assert!(is_public_ip(public.parse().unwrap()), "{public}");
        }
    }
}
