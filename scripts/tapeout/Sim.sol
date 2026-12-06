// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

// Simulation-only helper. It is never deployed: simulate-tapeout.ts places its runtime code at a dummy address
// with an eth_call state override, then runs mint -> tapeout -> eval in one read-only call.

interface ITransistors {
    function mint(uint256 id, uint256 amount) external payable;
}

interface ICircuits {
    function tapeout(bytes calldata netlist, uint32 nIn, uint32 nOut) external payable returns (uint256 id);
    function eval(uint256 id, bytes calldata inputs) external view returns (bytes memory);
}

contract Sim {
    function run(
        address cpu,
        address transistors,
        uint256 nandCount,
        uint256 mintValue,
        bytes calldata netlist,
        uint32 nIn,
        uint32 nOut,
        uint256 fee,
        bytes[] calldata inputs
    ) external returns (uint256 id, bytes[] memory outputs, uint256 gasMint, uint256 gasTapeout, uint256 gasEvalFirst) {
        uint256 g = gasleft();
        ITransistors(transistors).mint{value: mintValue}(0, nandCount);
        gasMint = g - gasleft();
        g = gasleft();
        id = ICircuits(cpu).tapeout{value: fee}(netlist, nIn, nOut);
        gasTapeout = g - gasleft();
        outputs = new bytes[](inputs.length);
        for (uint256 i = 0; i < inputs.length; i++) {
            g = gasleft();
            outputs[i] = ICircuits(cpu).eval(id, inputs[i]);
            if (i == 0) gasEvalFirst = g - gasleft();
        }
    }

    function onERC1155Received(address, address, uint256, uint256, bytes calldata) external pure returns (bytes4) {
        return this.onERC1155Received.selector;
    }

    function onERC1155BatchReceived(address, address, uint256[] calldata, uint256[] calldata, bytes calldata) external pure returns (bytes4) {
        return this.onERC1155BatchReceived.selector;
    }

    function onERC721Received(address, address, uint256, bytes calldata) external pure returns (bytes4) {
        return this.onERC721Received.selector;
    }

    receive() external payable {}
}
