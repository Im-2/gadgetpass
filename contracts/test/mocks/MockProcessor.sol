// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// Local stand-in for a TapeOut processor. It evaluates a TAP-02 NAND-only netlist exactly as specified
/// (signal 0 = 0, 1 = 1, inputs next, gate outputs after, outputs are the last nOut signals, LSB-first bits).
/// Used by the unit tests with the real taped-out v2 netlist. The fork test runs the real processor instead.
contract MockProcessor {
    mapping(uint256 => bytes) public nets;
    mapping(uint256 => uint32) public nInOf;
    mapping(uint256 => uint32) public nOutOf;

    function setCircuit(uint256 id, bytes calldata netlist, uint32 nIn, uint32 nOut) external {
        nets[id] = netlist;
        nInOf[id] = nIn;
        nOutOf[id] = nOut;
    }

    function circuitInfo(uint256 id) external view returns (uint32, uint32, uint32, uint32) {
        require(nets[id].length != 0, "no circuit");
        return (nInOf[id], nOutOf[id], 0, uint32(nets[id].length / 7));
    }

    function eval(uint256 id, bytes calldata input) external view returns (bytes memory) {
        bytes memory net = nets[id];
        require(net.length != 0, "no circuit");
        uint256 nIn = nInOf[id];
        uint256 nOut = nOutOf[id];
        uint256 gates = net.length / 7;
        uint8[] memory sig = new uint8[](2 + nIn + gates);
        sig[1] = 1;
        for (uint256 i = 0; i < nIn; i++) {
            uint8 bit = 0;
            if (i / 8 < input.length) bit = (uint8(input[i / 8]) >> (i % 8)) & 1;
            sig[2 + i] = bit;
        }
        for (uint256 g = 0; g < gates; g++) {
            uint256 o = g * 7;
            require(uint8(net[o]) == 0, "NAND only");
            uint256 a = (uint256(uint8(net[o + 1])) << 16) | (uint256(uint8(net[o + 2])) << 8) | uint8(net[o + 3]);
            uint256 b = (uint256(uint8(net[o + 4])) << 16) | (uint256(uint8(net[o + 5])) << 8) | uint8(net[o + 6]);
            sig[2 + nIn + g] = (sig[a] & sig[b]) ^ 1;
        }
        bytes memory out = new bytes((nOut + 7) / 8);
        uint256 total = sig.length;
        for (uint256 k = 0; k < nOut; k++) {
            if (sig[total - nOut + k] == 1) out[k / 8] = bytes1(uint8(out[k / 8]) | uint8(1 << (k % 8)));
        }
        return out;
    }
}

/// A processor that returns whatever it is told to, to check the contract does not trust bad output.
contract RogueProcessor {
    bytes public reply;
    bool public doRevert;
    bool public gasBomb;

    function setReply(bytes calldata r) external {
        reply = r;
    }

    function setRevert(bool v) external {
        doRevert = v;
    }

    function setGasBomb(bool v) external {
        gasBomb = v;
    }

    function circuitInfo(uint256) external pure returns (uint32, uint32, uint32, uint32) {
        return (7, 4, 0, 18);
    }

    function eval(uint256, bytes calldata) external view returns (bytes memory) {
        if (doRevert) revert("rogue");
        if (gasBomb) {
            while (true) {}
        }
        return reply;
    }
}
